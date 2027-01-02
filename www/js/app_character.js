/* 浮生 · app 分段 17：角色详情页（落地页、卡片档案、人物弧光）
 * v41 从 app.js 原样迁出（原 app.js 第 5514–6133 行，代码未改动）。经典脚本：顶层 function 仍是全局，
 * 顶层 const/let 进共享的全局词法作用域（其它脚本可按裸名访问，但不挂 window）。
 * 加载顺序见 index.html：js/app_*.js 按编号紧挨在 app.js 之前，顺序即原 app.js 内的先后。 */
/* 轻量剧场自动触发统一入口（仅最终助手回复落盘后调用；不写主线、不调模型）。 */
function theaterReplyDispatch(text, meta){
  try{
    var w = (typeof window !== "undefined" && window) ? window
      : ((typeof globalThis !== "undefined" && globalThis) ? globalThis : null);
    if(w && typeof w.__fsTheaterReply === "function") return w.__fsTheaterReply(text, meta || {});
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return false;
}
/* ============ 角色详情多 Tab (对标 C.AI 角色详情页: 资料/记忆/最近聊天) ============ */
let DETAIL = {runId:null, name:null, tab:"info", back:null};
/* 打磨#4: 导航代次。慢 run 的 guardRun 重放只认「最后一次请求」；
   加载期间用户改点其它角色时, 旧重放直接丢弃, 不得把新页面盖回旧角色。 */
let CHAR_DETAIL_SEQ = 0;
window.charDetail = (runId, name, back)=>{
/* run 数据按需加载：详情页同步渲染，未就绪先拉再重放 */
const __cdSeq = ++CHAR_DETAIL_SEQ;
if(isRealRun(runId) && !runReady(runId)){
  if(guardRun(runId, function(){ if(__cdSeq !== CHAR_DETAIL_SEQ) return; charDetail(runId, name, back); })) return;
}
DETAIL = {runId:runId, name:name, tab:"info", back:(back||null)};
renderDetail();
};
/* 游玩数据收藏/点赞开关（卡片详情落地页数据条用） */
window.toggleFavUI = ()=>{ try{ RP_STATS.toggleFav(DETAIL.runId, DETAIL.name); }catch(e){ console.warn('[fusheng]', e && e.message || e); } renderDetail(); };
window.toggleLikeUI = ()=>{ try{ RP_STATS.toggleLike(DETAIL.runId, DETAIL.name); }catch(e){ console.warn('[fusheng]', e && e.message || e); } renderDetail(); };
/* ---- 卡片详情落地页（P0）：徽章/数据条/CTA/简介/规格/开场/玩法说明/标签/档案 ----
 * 学电子姬AI 的 share 页结构，全部数据来自本地卡片 + 本地统计，不编造。 */
function cardOpenings(runId, name){
  let card = null;
  try{ card = (typeof RP !== "undefined" && RP.findCard) ? RP.findCard(runId, name) : null; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  let out = [];
  const push = (t, label)=>{
    t = String(t == null ? "" : t).trim();
    if(t && !out.some(o=>o.text === t)) out.push({text: t, label: String(label || "")});
  };
  if(card){
    const g0 = (card.greeting && String(card.greeting).trim()) || "";
    let menuPlaceholder = false;
    let rawAlts = [];
    try{
      if(typeof RP_TAVERN_SKIN !== "undefined" && RP_TAVERN_SKIN && typeof RP_TAVERN_SKIN.isHtmlMenuPlaceholder === "function"){
        let rawCard = card;
        if(runId === "imported" && typeof RP_CARDIMPORT !== "undefined" && typeof RP_CARDIMPORT.find === "function"){
          rawCard = RP_CARDIMPORT.find(name) || card;
        }
        rawAlts = rawCard.altGreetings || [];
        menuPlaceholder = RP_TAVERN_SKIN.isHtmlMenuPlaceholder(g0, { altGreetings: card.altGreetings || rawAlts, regexScripts: rawCard.regexScripts || card.regexScripts || [] });
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    if(g0 && !menuPlaceholder) push(g0, "");
    const alts = (Array.isArray(card.altGreetings) && card.altGreetings.length) ? card.altGreetings : rawAlts;
    (alts || []).forEach(g=>push(g, ""));
  }
  /* 2026-10-07: 管线 openings.json (蒸馏产物, 带情境标签), 卡片开场之后追加 */
  try{
    var run = (window.__DATA__ && window.__DATA__.runs || {})[runId] || {};
    var pops = (run.openings || {})[name] || [];
    pops.forEach(function(p){
      /* 打磨#1: 只收字符串或带 text 的对象; 无 text 的对象会被 String() 成
         "[object Object]" 当成开场白上屏(蒸馏产物字段缺失/格式漂移时真实触发)。 */
      if(typeof p === "string"){ push(p, ""); }
      else if(p && typeof p === "object" && typeof p.text === "string"){ push(p.text, p.situation); }
    });
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* 2026-12-19 五幕开场：本地自创开场追加在卡片/管线开场之后，不改已有顺序与内容 */
  try{
    if(typeof RP_OPENINGS5 !== "undefined" && RP_OPENINGS5 &&
       typeof RP_OPENINGS5.mergeOpenings === "function"){
      var scope = (typeof RP_OPENINGS5.scopeKey === "function")
        ? RP_OPENINGS5.scopeKey(runId, name)
        : ("nd_rp_openings5_v1::" + String(runId) + "::" + String(name));
      out = RP_OPENINGS5.mergeOpenings(out, RP_OPENINGS5.load(scope));
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return out.slice(0, 16);
}
function cardSettingChars(card){
  let n = 0;
  try{
    const f = card.fields || {};
    Object.keys(f).forEach(k=>{
      const v = f[k];
      if(typeof v === "string") n += v.length;
      else if(Array.isArray(v)) v.forEach(x=>{ n += String(x).length; });
    });
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return n;
}
/* P1 徽章体系：id → 名称 + 说明（移动端点徽章看说明，即 tooltip） */
const BADGE_DEFS = {
  official: {label:"官方", desc:"浮生内置角色，由小说蒸馏管线从原著提炼，不是网上搬来的"},
  custom: {label:"自创", desc:"你在「创作 · 写卡」页亲手创建的角色"},
  imported: {label:"导入", desc:"从 SillyTavern 标准角色卡导入，原汁原味"},
  multiop: {label:"多开场", desc:"自带多个开场白，开局前可以挑一个喜欢的进"},
  longset: {label:"长篇设定", desc:"人设档案超过 3000 字，细节丰富，不容易聊崩"},
  regular: {label:"常玩", desc:"你已经和 TA 开过 5 局以上，是老搭档了"},
};
function badgeLabel(id){ return (BADGE_DEFS[id] || {}).label || id; }
/* 通用轻提示 toast（徽章说明等） */
let TIP_TOAST_TIMER = null;
function tipToast(html){
  let el = document.getElementById("tipToast");
  if(!el){ el = document.createElement("div"); el.id = "tipToast"; el.className = "achv-toast"; document.body.appendChild(el); }
  el.innerHTML = html;
  openAnimated(el, "show");
  if(TIP_TOAST_TIMER) clearTimeout(TIP_TOAST_TIMER);
  TIP_TOAST_TIMER = setTimeout(()=>closeAnimated(el, "show"), 2600);
}
window.badgeTip = (id)=>{
  const d = BADGE_DEFS[id]; if(!d) return;
  tipToast(`<b>${esc(d.label)}</b><br><span class="dim">${esc(d.desc)}</span>`);
};
function cardBadges(runId, card, openings, settingChars, st){
  const b = [];
  const runs = (window.__DATA__ && window.__DATA__.runs) || {};
  if(runs[runId]) b.push("official");
  if(runId === "custom") b.push("custom");
  if(runId === "imported") b.push("imported");
  if(openings.length > 1) b.push("multiop");
  if(settingChars >= 3000) b.push("longset");
  if(st && st.s >= 5) b.push("regular");
  return b.slice(0, 4);
}
function cardTags(card){
  const out = [];
  const push = t=>{
    t = String(t == null ? "" : t).trim();
    if(!t || out.indexOf(t) >= 0 || out.length >= 12) return;
    if(!isChipTag(t)) return;
    out.push(t);
  };
  try{
    const f = card.fields || {};
    /* 分类以权威身份字段为准：faction_position / story_role / core_identity 描述的是
     * 人物实际职务与身份；role_tags 是逐人物自由生成的描述词，常与正文矛盾
     * （例：水浒传林冲/鲁智深正文写马军/步军头领，role_tags 却写成"梁山头领"，
     * 导致"步军头领"只数到 2 人）。仅当卡带身份字段时启用，导入/自创卡仍走 role_tags。 */
    const hasRole = !!(String(f.faction_position == null ? "" : f.faction_position).trim()
      || String(f.story_role == null ? "" : f.story_role).trim());
    if(hasRole){
      const src = [f.faction_position, f.story_role, f.core_identity]
        .map(x=>String(x == null ? "" : x)).join("\n");
      const RULES = [
        [/步军[^。；;\n]{0,12}(?:头领|将领|勇猛头领)|步军头领|步战头领/, "步军头领"],
        [/马军[^。；;\n]{0,12}(?:头领|将领)|马军头领|马军五虎将|马军八骠骑/, "马军头领"],
        [/水军[^。；;\n]{0,12}头领|水军头领/, "水军头领"],
        [/军师/, "军师"],
        [/第二把交椅/, "第二把交椅"],
        [/寨主|梁山泊主|聚义之主|梁山之主|第一把交椅/, "梁山泊主"],
        [/员外/, "员外"],
        [/圣女/, "圣女"],
        [/宗主/, "宗主"],
        [/反派|邪修[^。；;\n]{0,8}(?:首领|决策者)|谷主/, "反派首领"],
        [/守护者|隐修者|修仙引导者/, "守护者"],
        [/散修/, "散修"],
        [/丫鬟/, "丫鬟"],
        [/才女|诗家/, "才女"],
        [/公子/, "公子"],
        [/老封君|女家长|尊长/, "尊长"],
        [/当家主母|当家太太|当家少奶奶|当家人/, "当家人"],
        [/穷亲戚|远亲/, "穷亲戚"],
        [/少年学子|家塾|伴读|情友/, "少年学子"],
        [/主角|男主/, "主角"],
        [/母亲/, "母亲"],
        [/父亲\/丈夫|父亲角色|年轻父亲|家庭中的父亲/, "父亲"],
        [/邻居/, "邻居"],
        [/团伙首领|团伙[^。；;\n]{0,8}老大/, "团伙首领"],
        [/犯罪团伙|团伙成员|犯罪嫌疑人/, "犯罪团伙成员"],
        [/研究员|博士/, "研究员"],
        [/店员/, "店员"],
        [/主播/, "主播"],
        [/宠物犬|坐骑/, "宠物"],
        [/异常(?:事件)?管理局/, "异常管理局"],
        [/前女友/, "前女友"],
        [/幕后委托人|指使者/, "幕后主使"],
        [/父亲般的长者|生活导师|长者/, "长者"],
        [/同伴|玩伴|同校好友|好友/, "同伴"],
        [/配角|NPC/, "配角"]
      ];
      for(let i = 0; i < RULES.length; i++){
        if(RULES[i][0].test(src)){ push(RULES[i][1]); return out; }
      }
    }
    if(card.novel) push(card.novel);
    const rt = f.role_tags;
    let parts = [];
    if(Array.isArray(rt)) parts = rt;
    else if(typeof rt === "string"){
      const s = rt.trim();
      if(s.charAt(0) === "["){
        /* 打磨#6: 先直接 JSON.parse——旧写法先剥尾部 `[...]` 再解析,
           对合法 JSON 数组串(如 '["马军头领","豹子头"]')必剥空报错,
           回落分隔符拆分后产出带引号/方括号的脏标签上屏。剥尾解析仅作
           非纯 JSON 串(如 '…[ch12]' 尾巴)的旧兼容回退。 */
        try{
          const arr = JSON.parse(s);
          if(Array.isArray(arr)) parts = arr;
        }catch(e){
          try{
            const arr = JSON.parse(s.replace(/\s*\[[^\]]*\]\s*$/, ""));
            if(Array.isArray(arr)) parts = arr;
          }catch(e2){ /* 非 JSON 数组，走分隔符拆分 */ }
        }
      }
      if(!parts.length) parts = s.split(/[；;、,，\n]/);
    } else if(rt) parts = [rt];
    parts.forEach(t=>{
      const x = String(t == null ? "" : t)
        .replace(/^\s*[-•]\s*/, "")
        .replace(/\[(?:ch|cameo|S)[^\]]*\]/gi, "")
        .replace(/[。；;，,\s]+$/, "")
        .trim();
      push(x);
    });
    if(card.raw && Array.isArray(card.raw.tags)) card.raw.tags.forEach(push);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return out;
}
/* 分类 chips 只收"身份式"短标签：过滤剧情描述长句（多为原文剧透，如"被宋江赐死…"） */
function isChipTag(t){
  if(t.length > 6) return false;
  if(/[。！？]$/.test(t)) return false;
  return true;
}
/* 用指定开场白开聊：清掉当前历史，进聊天时首条 AI 消息用该开场。
 * U1 修复（2026-12-09 kimi 审计 P0）：已有真实进度（有用户消息）时，先自动备份
 * 进该角色自己的存档（nd_saves_<chatKey>，与抽屉「开新聊天」同口径），再弹确认；
 * 取消＝按续聊进入、不清史；备份失败＝中止重开，绝不无声清零。 */
window.chatWithOpening = async (runId, name, idx)=>{
  var k = chatKey(runId, name);
  var old = null;
  /* P1-4: 读历史失败绝不能当成"没有进度"继续清史——直接中止开聊并给可见提示 */
  try{ old = getHist(k); }
  catch(e){ uiMessage("聊天记录读取失败", "已取消换开场，避免误清当前对话。请稍后重试。"); return; }
  var hasProgress = !!(old && old.some(function(m){ return m && m.role === "user"; }));
  if(hasProgress){
    var backed = false;
    try{
      var sk = "nd_saves_" + k;
      var ss = [];
      try{ var raw = savesStoreGet(sk); ss = raw ? JSON.parse(raw) : []; if(!Array.isArray(ss)) ss = []; }catch(e2){ ss = []; }
      var def = new Date().toLocaleString("zh-CN", {month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit"});
      var mem = null;
      try{ mem = RP_MEM.get(runId, name); }catch(e3){ mem = null; }
      ss.push({id: Date.now(), name: "重开前自动备份 " + def, ts: Date.now(), parentId: null, history: old, mem: mem, plot: null});
      savesStoreSet(sk, JSON.stringify(ss));
      backed = true;
    }catch(e){ backed = false; }
    if(!backed){
      uiMessage("自动备份失败", "已取消重开。请先在聊天里手动存档，再换开场。");
      return;
    }
    if(!(await uiConfirm("确定重开？", "「" + esc(name) + "」已有一段进行中的剧情。<br>换新开场会清空当前对话（已自动备份到该角色的存档里，可随时读回）。", "重开"))){
      startChat(runId, name);
      return;
    }
  }
  /* 打磨#3(P1-4 同族漏洞): 清史写失败不能再静默继续——旧历史还在、
     pendingOpening 已置, 带着新开场进旧剧情就是状态不一致。失败即中止并提示。 */
  try{ saveHist(k, []); }
  catch(e){
    console.warn('[fusheng]', e && e.message || e);
    uiMessage("聊天记录写入失败", "已取消换开场，避免当前对话与开场选择错位。请清理存档后重试。");
    return;
  }
  window.__pendingOpening = idx;
  startChat(runId, name);
};
/* P1 开场选择器半屏：列出开场 + 随机开场 */
/* P0-15：原来只能点遮罩或直接挑一个开场，取消路径等于没有。
   补三样：「取消」按钮（后降为底部 ghost 小按钮，不抢开场卡片的戏）、把把手做成可点、Esc 关闭。
   Esc 处理器只挂一次（openSheet 会被反复调用），靠 sheet 的 .on 判活。 */
window.__opensheetEsc = (e)=>{
  if(e.key !== "Escape") return;
  const sh = document.getElementById("opensheet");
  if(sh && sh.classList.contains("on")) openSheet(false);
};
try{
  if(document && typeof document.addEventListener === "function" && !window.__opensheetEscBound){
    window.__opensheetEscBound = true;
    document.addEventListener("keydown", window.__opensheetEsc);
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
window.openSheet = (on, runId, name)=>{
let sh = document.getElementById("opensheet");
let sc = document.getElementById("openscrim");
if(!on){ if(sh) closeAnimated(sh, "on"); if(sc) closeAnimated(sc, "on"); return; }
const ops = cardOpenings(runId, name);
/* 本地口味排序：只换展示顺序，onclick 仍传原下标；样本不足时原顺序。
 * 打磨#2: 排序器一旦返回越界/重复/非数字下标, ops[i] 为 undefined 会直接
 * TypeError 炸掉整个面板(点卡片无反应)。清洗下标序列: 合法项保序、
 * 非法项丢弃、漏项追加尾部; 清洗结果不合法则整盘回落原顺序。 */
let opOrder = ops.map((_, i)=>i);
try{
  if(typeof prefRankOpeningOrder === "function"){
    const ranked = prefRankOpeningOrder(ops);
    if(Array.isArray(ranked)){
      const seen = new Set();
      const clean = [];
      ranked.forEach(i=>{
        if(Number.isInteger(i) && i >= 0 && i < ops.length && !seen.has(i)){ seen.add(i); clean.push(i); }
      });
      ops.forEach((_, i)=>{ if(!seen.has(i)){ seen.add(i); clean.push(i); } });
      if(clean.length === ops.length) opOrder = clean;
    }
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(!sh){
sc = document.createElement("div"); sc.id = "openscrim"; sc.className = "scrim msscrim";
sc.onclick = ()=>openSheet(false);
document.body.appendChild(sc);
sh = document.createElement("div"); sh.id = "opensheet"; sh.className = "msgsheet";
sh.setAttribute("role","dialog"); sh.setAttribute("aria-modal","true");
sh.setAttribute("aria-label","选择开场");
document.body.appendChild(sh);
}
/* 把手也可点：点它 = 取消（原来它只是 4px 装饰条，用户看得出能拖却拖不动） */
const hd = sh.querySelector(".mshandle");
if(hd) hd.addEventListener("click", ()=>openSheet(false));
const nums = ["一","二","三","四","五","六","七","八"];
/* 面板内容：开场是主角——每个开场做成卡片（标题 + 预览，CSS 两行截断）；
   取消降为底部不抢眼的 ghost 小按钮（Esc / 点遮罩 / 点把手也能关，见 __opensheetEsc）。
   .opitem 类名与 pickOpening 点击契约不变（e2e 与单测靠它进聊）。 */
sh.innerHTML = `<div class="mshandle" role="separator" aria-hidden="true"></div><div class="msprev">选个开场，和 ${esc(name)} 开聊</div>`
+ opOrder.map((i)=>{
const g = ops[i];
const prev = g.text.length > 110 ? g.text.slice(0, 110) + "…" : g.text;
const lab = g.label || ("开场" + (nums[i] || (i+1)));
return `<button class="msitem opitem opcard" onclick="pickOpening('${jq(runId)}','${jq(name)}',${jq(i)})"><span class="opn">${esc(lab)}</span><span class="opp">${esc(prev)}</span></button>`;
}).join("")
+ `<button class="msitem opcard oprand" onclick="pickOpening('${jq(runId)}','${jq(name)}',-1)"><span class="opn">随机开场</span><span class="opp">不用挑，随机选一个开场直接开聊</span></button>`
+ `<button class="msitem mscancel mscancel-lite" onclick="openSheet(false)" aria-label="关闭开场选择">取消</button>`;
openAnimated(sc, "on"); openAnimated(sh, "on");
/* 焦点进面板，Esc / Tab 都有落点 */
setTimeout(()=>{ const c=sh.querySelector(".mscancel"); if(c && sh.classList.contains("on")) c.focus(); }, 60);
};
window.pickOpening = (runId, name, idx)=>{
if(idx >= 0){
/* 明确挑开场 = 偏好信号；随机开场不记。只写本机偏好，不碰聊天历史/记忆。 */
try{ if(typeof prefRecordOpening === "function") prefRecordOpening(runId, name, idx, cardOpenings(runId, name)); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
openSheet(false);
if(idx < 0){
const n = cardOpenings(runId, name).length;
idx = n ? Math.floor(Math.random() * n) : 0;
}
chatWithOpening(runId, name, idx);
};
function cardLandingHTML(runId, nm, card, run){
  const openings = cardOpenings(runId, nm);
  const settingChars = cardSettingChars(card);
  let st = null;
  try{ st = (typeof RP_STATS !== "undefined") ? RP_STATS.get(runId, nm) : null; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* RP_STATS 缺失时的展示兜底（脚本加载顺序异常也不崩） */
  const SF = (typeof RP_STATS !== "undefined" && RP_STATS.fmt) ? RP_STATS.fmt : (n=>String(Math.round(n || 0)));
  const avgOf = (s)=>{ try{ return RP_STATS.avgTurns(s); }catch(e){ return 0; } };
  const badges = cardBadges(runId, card, openings, settingChars, st);
  let memN = 0;
  try{ const mst = (typeof RP_MEM !== "undefined") ? RP_MEM.get(runId, nm) : null; memN = (mst && mst.short ? mst.short.length : 0); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  const novel = run.novel || card.novel || "";
  const brief = String((card.fields || {}).core_identity || "").split("\n")[0] || "";
  const tags = cardTags(card);
  let h = "";
  /* 1. 徽章行（v42：头像/名字/出处移到页首大立绘 charHeroHTML，这里只留徽章） */
  if(badges.length) h += `<div class="char-badges">` + badges.map(b=>`<span class="tagchip clickable" onclick="badgeTip('${b}')">${esc(badgeLabel(b))}</span>`).join("") + `</div>`;
  /* 1b. 卡字段本地覆盖提示（2026-12-04）：findCard 已合并覆盖层并挂
   * fieldOverrides，这里把「哪些字段是本地改过的」亮出来，与世界卡覆盖层
   * 的「已改」口径一致；原著数据未动，让小助手改回或撤销即可还原。 */
  const ovfKeys = (card.fieldOverrides && typeof card.fieldOverrides === "object") ? Object.keys(card.fieldOverrides) : [];
  if(ovfKeys.length){
    const lb = (k)=> (typeof RP_PROMPT !== "undefined" && RP_PROMPT.LABELS && RP_PROMPT.LABELS[k]) || k;
    h += `<div class="hint" style="margin:2px 0 8px">本地已改：${ovfKeys.map(k=>esc(lb(k))).join("、")}（覆盖层生效中，原著数据未动；让小助手改回或撤销即可还原）</div>`;
  }
  /* 2. 数据（v42：开局/轮数/token 消耗不再占首屏，收进可展开的「数据」；收藏/点赞移到头图右上角） */
  if(st && (st.s || st.t || st.fav || st.like)){
    const avg = avgOf(st), tot = st.pi + st.po;
    h += `<details class="card statfold"><summary class="t">数据 <span class="kv">开局 · 轮数 · 消耗</span></summary>`
      + `<div class="kv stat-line">开局 ${st.s} 次 · 共 ${st.t} 轮 · 平均 ${avg.toFixed(1)} 轮/局</div>`
      + `<div class="kv stat-line stat-line-sub">累计消耗约 ${SF(tot)} tokens <span class="stat-faint">(输入约${SF(st.pi)} / 输出约${SF(st.po)})</span></div>`
      + `</details>`;
  }
  /* 3. 简介 */
  if(brief) h += `<h2 class="sec">简介</h2><div class="card"><div class="card-brief">${esc(brief)}</div></div>`;
  /* 4. 规格网格 */
  const avgW = (st && st.s) ? (st.t / st.s).toFixed(0) + "轮/局" : "—";
  h += `<h2 class="sec">规格</h2><div class="specgrid">`
    + `<div class="spec"><div class="v">${openings.length ? openings.length + "个" : "AI生成"}</div><div class="k">开场</div></div>`
    + `<div class="spec"><div class="v">${settingChars ? "约" + SF(settingChars) + "字" : "—"}</div><div class="k">设定</div></div>`
    + `<div class="spec"><div class="v">${memN}条</div><div class="k">记忆</div></div>`
    + `<div class="spec"><div class="v">${avgW}</div><div class="k">平均轮数</div></div>`
    + `</div>`;
  /* 5. 开场列表 */
  if(openings.length){
    h += `<h2 class="sec">开场 · ${openings.length} 个</h2>`;
    h += openings.map((g, i)=>{
      /* cardOpenings() 返回 {text,label} 对象(P1 开场标签), 不是字符串。
         原来这里当字符串用 g.length/g.slice, 结果整页渲染成 [object Object]。 */
      const txt = String((g && g.text) || "");
      const prev = txt.length > 72 ? txt.slice(0, 72) + "…" : txt;
      return `<div class="card card--tap" onclick="chatWithOpening('${jq(runId)}','${jq(nm)}',${jq(i)})">`
        + `<div class="kv">开场${["一","二","三","四","五","六","七","八"][i] || (i+1)}</div>`
        + `<div class="opn-text">${esc(prev)}</div>`
        + `<div class="opn-go">用这个开场开聊 ›</div></div>`;
    }).join("");
  } else {
    h += `<div class="hint hint-tight">这张卡没有固定开场白，开聊后 AI 会根据人设现场生成开场。</div>`;
  }
  /* 5b. 五幕开场工作室入口（无需新路由，事件由 openings5BindEntry 绑定） */
  h += `<div class="btnrow op5-entry-row" style="margin-top:8px"><button class="btn ghost op5-entry" type="button" data-op5-open="1">✨ 五幕开场</button></div>`;
  /* 6. 玩法说明（由本地数据自动生成，不编造）。P1-19：说明性文字默认折起来，
     详情页首屏要留给「这人是谁 / 怎么开聊」，不是三段使用手册。 */
  h += `<details class="card"><summary class="t">玩法说明</summary>`
    + `<div class="kvline"><b>怎么开始</b>：点「开始对话」${openings.length ? "，或挑一个开场进入" : ""}——${esc(nm)}会先和你打招呼，之后你说一句、它回一句。</div>`
    + `<div class="kvline"><b>它记得什么</b>：${memN ? "已经有 " + memN + " 条记忆，聊过的关键事不会忘" : "聊天中提到的关键信息会自动记下来，越聊越记得你们的事"}。</div>`
    + `<div class="kvline"><b>小贴士</b>：想换走向直接说；某句不满意可以重抽；重要的设定可以写进世界书长期生效。</div>`
    + `</details>`;
  /* 7. 标签 */
  if(tags.length) h += `<h2 class="sec">标签</h2><div class="tagrow">` + tags.map(t=>`<span class="tagchip">${esc(t)}</span>`).join("") + `</div>`;
  /* B7 卡片档案入口: 聚合页(worldbook/多开场/卡面字段/示例对话/标签/AI 补完标注),
     外加一份「蒸馏产物 · 导入卡天然没有」的缺席说明。蒸馏卡也能进, 只是那节会说明
     六大产物页在 run 侧、这里只看卡自带的东西。 */
  h += `<div class="btnrow" style="margin-top:8px"><button class="btn ghost" onclick="openCardArchive('${jq(runId)}','${jq(nm)}')">📁 卡片档案</button>`
    + `<button class="btn ghost srcbtn" onclick="viewCardSource('${jq(runId)}','${jq(nm)}')">📖 查看设定源码（只读学习）</button></div>`;
  /* 8. 档案（原有字段分组） */
  const groups = [["identity","身份"],["core","内核"],["speech","说话方式"],["appearance","外貌与举止"],["background","背景"]];
  const arch = groups.map(g=>{
    const txt = RP_PROMPT.renderFields(card, RP_PROMPT.LAYERS[g[0]]);
    return txt ? `<h2 class="sec">${g[1]}</h2><div class="card">`
      + txt.split("\n").map(l=>`<div class="kvline">${esc(l)}</div>`).join("") + `</div>` : "";
  }).join("");
  if(arch) h += `<h2 class="sec">档案</h2>` + arch.replace(/<h2 class="sec">[^<]*<\/h2>/g, "");
  /* 2026-12-16 人物级关键事件(蒸馏 char_events): 档案页只作资料展示; 带阶段标签 */
  try{
    const cev = (card && card._charEvents) || [];
    if(cev.length){
      const slab = {early: "前期", mid: "中期", late: "后期"};
      h += `<h2 class="sec">关键事件</h2><div class="card">` + cev.slice(0, 10).map(e =>
        `<div class="kvline">` + (e.stage && slab[e.stage] ? `<span style="opacity:.65">[${slab[e.stage]}]</span> ` : "")
        + (e.time_marker ? `[${esc(e.time_marker)}] ` : "") + esc(e.event || "") + `</div>`).join("") + `</div>`;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* 8b. 证据与矛盾（2026-11-24 蒸馏全利用四期）：证据元数据此前躺卡里无人看。
     计数渲染成可信度行，出处/矛盾原样展示——画像有多可信，用户自己判断。 */
  const evf = card.fields || {};
  const evVal = (x)=>{ if(x == null) return ""; if(typeof x === "object") return String(x.v != null ? x.v : (Array.isArray(x) ? x.join("；") : "")).trim(); return String(x).trim(); };
  const evCounts = [["description_count","描写"],["dialogue_count","对白"],["thought_count","心理"],["chunk_count","蒸馏块"]]
    .map(([k, lb])=>{ const v = evVal(evf[k]); return v ? `${lb} ${esc(v)}` : ""; }).filter(Boolean);
  const evSrc = evVal(evf.evidence_source), evCon = evVal(evf.contradiction_note);
  if(evCounts.length || evSrc || evCon){
    h += `<h2 class="sec">证据与矛盾</h2><div class="card">`
      + (evCounts.length ? `<div class="kvline">取材量：${evCounts.join(" · ")}</div>` : "")
      + (evSrc ? `<div class="kvline">证据出处：${esc(evSrc)}</div>` : "")
      + (evCon ? `<div class="kvline">矛盾记录：${esc(evCon)}</div>` : "")
      + `</div>`;
  }
  /* 8c. 心迹（2026-11-25 好感等级解锁，借鉴 Tipsy Heart Reveal）：
     与 prompt 侧门控同一套档位——用户能看见深层内容随好感逐步披露。 */
  try{
    const tier = (typeof RP_WIRING !== "undefined" && RP_WIRING.favorTier) ? RP_WIRING.favorTier(runId, nm) : null;
    if(tier){
      const row = (label, need, on)=>`<div class="kvline">${on ? "🔓" : "🔒"} ${esc(label)} <span style="opacity:.65">${on ? "已解锁" : ("好感 " + need + " 解锁")}</span></div>`;
      /* 进度条 + 下一档预告（2026-11-25 借鉴 Tipsy 解锁呈现）：档位刻度
       * 0/20/40/60/80 与 favorTier 同源；预告只报最近的未解锁项。 */
      const NEXTS = [[40, "自我认知 · 内心冲突"], [60, "私密自我 · 判词全文"], [80, "心声独白"]];
      const nxt = NEXTS.find(x => tier.value < x[0]);
      const prog = `<div class="favbar" role="progressbar" aria-label="好感进度" aria-valuenow="${tier.value}" aria-valuemin="0" aria-valuemax="100"><i style="transform:scaleX(${Math.max(0, Math.min(100, tier.value))/100})"></i></div>`
        + `<div class="kvline" style="opacity:.8">${nxt ? ("下一解锁：好感 " + nxt[0] + " 的「" + nxt[1] + "」，还差 " + (nxt[0] - tier.value)) : "深层心迹已全部解锁"}</div>`;
      h += `<h2 class="sec">心迹 · 好感 ${tier.value}（${esc(tier.levelName)}）</h2><div class="card">`
        + prog
        + row("喜好与厌恶", 0, true)
        + row("自我认知 · 内心冲突", 40, tier.gates.inner)
        + row("私密自我 · 判词全文", 60, tier.gates.deep)
        + row("心声独白", 80, tier.gates.voice)
        + `<div class="kvline" style="opacity:.65">聊得越深，TA 对你敞开的越多；解锁只影响深层字段的披露，基础画像不受影响。</div></div>`;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* 9. CTA（P1-19：原先顶部、底部各渲染一次巨型胶囊，把近 1/4 屏高吃掉，
     而这一页真正能做的动作只有一个。收成 sticky 底部单条，随滚动常驻。） */
  h += `<div class="ctadock"><button class="btn landcta" onclick="chatWith('${jq(runId)}','${jq(nm)}')">${typeof icon === "function" ? icon("chat",20) : ""} 开始对话</button></div>`;
  return h;
}
/* ============ B7 卡片档案聚合页 ============
 * 蒸馏剧本的六大产物页(人物/大纲/关系/剧情线/世界/更多)全部挂在 openRun() 之后的 RUN 上,
 * 导入卡没有 RUN.__DATA__.runs["imported"] 恒为 undefined, 所以那一整排 tab 结构上不可达。
 * 退一步把 openRun 分流到 charDetail 只是换个入口, 产品上仍然是"导入卡看不到自己的资料"。
 *
 * 这里做的是真的聚合: 把这张卡自带的东西(worldbook 条目 / 多开场白 / 示例对话 /
 * 场景·系统提示 / 标签 / aiFilled 标注)汇进一个可浏览面板, 世界书那节复用现成的
 * loreRowsHTML(与 renderLoreList 同款渲染器), 开场白那节复用 cardOpenings。
 *
 * 铁律: 只渲染卡上真实有的字段。蒸馏产物(profiles / sections / outline_md / 静态关系 /
 * 伏笔 / 冲突 / 判词脂批)导入卡天然没有, 这里逐条给 honest 空态 —— 说清"这是什么、
 * 为什么没有、可以怎么补", 绝不拿别处的数据凑数, 也不编一条静态关系出来。
 */
const ARC_PROD = [
  ["人物档案 profiles", "导入卡只带一个角色自己的设定，没有同书其他角色的档案表。"],
  ["分段大纲 sections", "ST 卡不含分段大纲。导入时若有大纲正文，会出现在下面的「场景 · 系统提示」里。"],
  ["静态人物关系 relations", "ST 卡没有关系表。群聊时可以在「角色关系」里手写；单聊里聊天满 6 轮后，AI 抽取的动态关系会自动积累到「关系管理」。"],
  ["剧情线", "因果事件图是系统整理的产物，导入卡没有。卡片自带的 worldbook 条目已经列在下面。"],
  ["世界卡 worldcard", "世界卡只随蒸馏剧本生成，导入卡没有。卡片自带的世界书（若有）就是这里全部的世界设定。"],
  ["伏笔 / 冲突 / 修正", "伏笔、冲突点、反 OOC 纠错都是管线产物，导入卡没有。"],
  ["判词 / 脂批 / 方法论", "红楼专属的呈现层，导入卡没有。"],
];
window.archiveBack = ()=>{
  __backAction = null;
  try{ document.body.classList.remove("chatmode","immersive"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  renderDetail();
};
/* 世界书条目行: 与 renderLoreList 用同一套 normLore + 行样式, 不另写一份渲染器 */
function loreRowsHTML(arr){
  if(!arr.length) return "";
  return arr.map((e,i)=>{
    const n = normLore(e,i);
    return `<div class="card"><div class="row"><div style="flex:1">
<div class="name">${esc(loreTitle(n,i))} ${n.constant?'<span class="badge warn">常驻</span>':""} ${!n.enabled?'<span class="badge">停用</span>':""}</div>
<div class="meta">触发词：${esc((n.key||[]).join("、")||"无")} · P${n.priority} · 约 ${RP_PROMPT.estTokens(n.content||"")} tok</div>
</div></div>${n.content?`<div class="kvline">${esc(String(n.content).slice(0,220))}${String(n.content).length>220?"…":""}</div>`:""}</div>`;
  }).join("");
}
/* ============ 剧情大纲 · 面（手动导入/推进 + AI 生成候选；候选不落盘） ============ */
const OUTLINE_GEN_RECENT_N = 8;
const OUTLINE_GEN_RECENT_MAX = 2000;
let OUTLINE_GENERATING = false;
let OUTLINE_CANDIDATE = false;
/* 只有导入卡/自创卡允许生成面大纲；蒸馏 run（runId 既非 imported 也非 custom）禁用。 */
function outlineGenAllowed(runId){
  return runId === "imported" || runId === "custom";
}
function outlineGenToast(msg){
  try{ if(typeof rpToast === "function"){ rpToast(msg); return; } }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{ outlinePanelMsg(msg); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function outlineGenCfg(){
  try{
    if(typeof LLM !== "undefined" && LLM && typeof LLM.resolve === "function")
      return LLM.resolve("assist") || {};
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(typeof RP_LLM !== "undefined" && RP_LLM && typeof RP_LLM.config === "function")
      return RP_LLM.config() || {};
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{ if(typeof getCfg === "function") return getCfg() || {}; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return {};
}
/* 当前卡聊天的最近正文：优先沿用 RP_AIFILL._recentChatCtx（读现有聊天历史 helper），
 * 失败再回落 getHistSafe / localStorage。取最近 8 条并截到约 2000 字，不写任何存储。 */
function outlineRecentText(runId, nm){
  const key = "nd_chat_" + String(runId == null ? "" : runId) + "_" + String(nm == null ? "" : nm);
  try{
    if(typeof RP_AIFILL !== "undefined" && RP_AIFILL && typeof RP_AIFILL._recentChatCtx === "function"){
      const t = RP_AIFILL._recentChatCtx(OUTLINE_GEN_RECENT_N, key);
      if(t) return String(t).slice(-OUTLINE_GEN_RECENT_MAX);
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    let h = null;
    if(typeof getHistSafe === "function") h = getHistSafe(key);
    else if(typeof getHist === "function") h = getHist(key);
    else if(typeof localStorage !== "undefined" && localStorage){
      const raw = localStorage.getItem(key);
      h = raw ? JSON.parse(raw) : [];
    }
    if(!Array.isArray(h)) return "";
    const lines = h.filter(m => m && typeof m === "object" && String(m.content == null ? "" : m.content).trim())
      .slice(-OUTLINE_GEN_RECENT_N)
      .map(m => {
        const who = m.role === "user" ? "我" : (m.name || nm || "TA");
        return who + "：" + String(m.content == null ? "" : m.content).slice(0, 300);
      });
    return lines.join("\n").slice(-OUTLINE_GEN_RECENT_MAX);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return "";
}
function outlineScopeFor(card, runId, nm){
  const cname = (card && card.name) || nm || "";
  const rid = runId == null ? "imported" : runId;
  /* 档案页可能停在别的聊天上：只有当前 CHAT 与本卡一致时才走 scopeFor 的 CHAT 口径，
   * 否则按本卡 runId/name 生成，保证与聊天时 prompt 注入的 scope 同 key。 */
  let chatMatch = true;
  try{
    if(typeof CHAT !== "undefined" && CHAT){
      if(CHAT.mode === "group" || CHAT.mode === "traverse") chatMatch = false;
      else chatMatch = String(CHAT.name || "") === String(cname) &&
        String(CHAT.runId || "imported") === String(rid);
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(chatMatch){
      if(typeof RP_OUTLINE !== "undefined" && RP_OUTLINE && typeof RP_OUTLINE.scopeFor === "function")
        return RP_OUTLINE.scopeFor(card || {name: cname}, {runId: rid, name: cname});
      if(typeof RP_VARS !== "undefined" && RP_VARS && typeof RP_VARS.scopeFor === "function")
        return RP_VARS.scopeFor(card || {name: cname}, {runId: rid, name: cname});
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(typeof RP_OUTLINE !== "undefined" && RP_OUTLINE && typeof RP_OUTLINE.scopeKey === "function")
      return RP_OUTLINE.scopeKey(rid, cname);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return "nd_rp_outline_v1::" + String(rid) + "::" + String(cname);
}
function outlineMetaHTML(o){
  const beats = (o && Array.isArray(o.beats)) ? o.beats : [];
  if(!beats.length) return "当前节点 0 / 共 0 节点";
  let cur = 1;
  try{ cur = (typeof RP_OUTLINE !== "undefined" && RP_OUTLINE && RP_OUTLINE.clampCursor)
    ? RP_OUTLINE.clampCursor(o.cursor, beats.length) : 1; }catch(e){ cur = 1; }
  return "当前节点 " + cur + " / 共 " + beats.length + " 节点";
}
function outlineListHTML(o){
  if(typeof RP_OUTLINE === "undefined" || !RP_OUTLINE)
    return `<div class="empty">大纲模块未加载</div>`;
  const beats = (o && Array.isArray(o.beats)) ? o.beats : [];
  if(!beats.length)
    return `<div class="empty">还没有手动导入的大纲<br><span style="font-size:calc(12px * var(--fs))">粘贴 &lt;outline_widget&gt; 或 Beat/Scene 文本后点「解析并应用」。注入 prompt 的只有当前节点与下一节点。</span></div>`;
  let cur = 1;
  try{ cur = RP_OUTLINE.clampCursor(o.cursor, beats.length); }catch(e){ cur = 1; }
  return `<div class="outline-list">` + beats.map((b,i)=>{
    const on = (i + 1 === cur);
    const meta = [b && b.time, b && b.type].filter(Boolean).map(x=>String(x)).join(" · ");
    return `<div class="card outline-beat${on ? " on" : ""}">`
      + `<div class="name" style="font-size:calc(14px * var(--fs))">${on ? '<span class="badge warn">当前</span> ' : ""}${esc((b && b.title) || "未命名")}</div>`
      + (meta ? `<div class="meta">${esc(meta)}</div>` : "")
      + (b && b.line ? `<div class="meta">所属线：${esc(b.line)}</div>` : "")
      + (b && b.outcome ? `<div class="kvline"><b>结果</b>：${esc(b.outcome)}</div>` : "")
      + (b && b.scene ? `<div class="kvline"><b>Scene</b>：${esc(b.scene)}</div>` : "")
      + `</div>`;
  }).join("") + `</div>`;
}
function outlinePanelMsg(msg){
  const el = document.getElementById("outlineMsg");
  if(el) el.textContent = msg || "";
}
function outlinePanelRefresh(runId, nm, card, scope){
  if(typeof RP_OUTLINE === "undefined" || !RP_OUTLINE) return null;
  const sc = scope || outlineScopeFor(card, runId, nm);
  const o = RP_OUTLINE.load(sc);
  const metaEl = document.getElementById("outlineMeta");
  const listEl = document.getElementById("outlineList");
  if(metaEl) metaEl.innerHTML = outlineMetaHTML(o);
  if(listEl) listEl.innerHTML = outlineListHTML(o);
  return o;
}
function outlinePanelBind(runId, nm, card){
  if(typeof RP_OUTLINE === "undefined" || !RP_OUTLINE) return;
  const scope = outlineScopeFor(card, runId, nm);
  const applyBtn = document.getElementById("outlineApply");
  const backBtn = document.getElementById("outlineBack");
  const advBtn = document.getElementById("outlineAdvance");
  const genBtn = document.getElementById("outlineGen");
  OUTLINE_CANDIDATE = false;
  if(applyBtn) applyBtn.onclick = ()=>{
    const ta = document.getElementById("outlineRaw");
    const saved = RP_OUTLINE.applyDraft(scope, ta ? ta.value : "");
    if(!saved){
      outlinePanelMsg("解析失败：未找到 Beat 节点（需含 Beat: 时间|标题|类型|所属线|结果 与 Scene: 行）");
      return;
    }
    OUTLINE_CANDIDATE = false;
    try{ if(ta && ta.removeAttribute) ta.removeAttribute("data-candidate"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    outlinePanelRefresh(runId, nm, card, scope);
    outlinePanelMsg("已应用 " + saved.beats.length + " 个节点");
  };
  if(genBtn){
    const allowed = outlineGenAllowed(runId);
    if(!allowed){
      genBtn.disabled = true;
      genBtn.onclick = null;
      genBtn.title = "仅导入卡/自创卡可生成；蒸馏 run 不生成面大纲";
    }else{
      genBtn.disabled = false;
      genBtn.title = "读取最近聊天生成候选大纲；先填入文本框，点「解析并应用」才保存";
      genBtn.onclick = ()=>{
        try{
          const p = outlineGenerate(runId, nm, card);
          if(p && typeof p.catch === "function")
            p.catch(e => { outlinePanelMsg("生成失败：" + ((e && e.message) || e)); outlineGenToast("AI 生成大纲失败"); });
        }catch(e){
          outlinePanelMsg("生成失败：" + ((e && e.message) || e));
          outlineGenToast("AI 生成大纲失败");
        }
      };
    }
  }
  if(advBtn) advBtn.onclick = ()=>{
    const cur = RP_OUTLINE.advance(scope);
    if(cur == null){ outlinePanelMsg("还没有可推进的大纲，请先解析并应用"); return; }
    outlinePanelRefresh(runId, nm, card, scope);
    outlinePanelMsg("已推进到第 " + cur + " 节点");
  };
  if(backBtn) backBtn.onclick = ()=>{
    const o = RP_OUTLINE.load(scope);
    const cursor = (o && o.cursor) ? o.cursor : 1;
    const cur = RP_OUTLINE.relocate(scope, cursor - 1);
    if(cur == null){ outlinePanelMsg("还没有可回退的大纲，请先解析并应用"); return; }
    outlinePanelRefresh(runId, nm, card, scope);
    outlinePanelMsg("已回到第 " + cur + " 节点");
  };
  const judgeBtn = document.getElementById("outlineJudge");
  if(judgeBtn) judgeBtn.onclick = ()=>{
    try{
      const p = outlineJudge(runId, nm, card);
      if(p && typeof p.catch === "function") p.catch(e => outlinePanelMsg("判断失败：" + ((e && e.message) || e)));
    }catch(e){ outlinePanelMsg("判断失败：" + ((e && e.message) || e)); }
  };
}
/* AI 判断推进：只调用一次二值 judge；仅当返回「推进」且有下一节点时推进游标。 */
async function outlineJudge(runId, nm, card){
  if(OUTLINE_GENERATING) return false;
  if(typeof RP_OUTLINE === "undefined" || !RP_OUTLINE || typeof RP_OUTLINE.buildJudgePrompt !== "function"
     || typeof RP_OUTLINE.parseDecision !== "function"
     || typeof RP_NET === "undefined" || !RP_NET || typeof RP_NET.complete !== "function"){
    outlinePanelMsg("判断失败：大纲或模型模块未加载"); return false;
  }
  const scope = outlineScopeFor(card, runId, nm);
  const o = RP_OUTLINE.load(scope);
  if(!o || !o.beats || !o.beats.length){ outlinePanelMsg("还没有大纲，请先解析并应用"); return false; }
  const proj = RP_OUTLINE.project(o.beats, o.cursor || 1);
  if(!proj || !proj.next){ outlinePanelMsg("已是大纲最后一个节点，无需判断推进"); return false; }
  const cfg = outlineGenCfg();
  if(!cfg || !cfg.key || !cfg.base || !cfg.model){
    try{ if(typeof llmNeedCfg === "function") llmNeedCfg("assist"); }catch(e){}
    outlinePanelMsg("还没设置小助手模型，请去设置补地址、Key 和模型"); return false;
  }
  const btn = document.getElementById("outlineJudge");
  const label = btn ? String(btn.textContent || "AI 判断推进") : "AI 判断推进";
  OUTLINE_GENERATING = true;
  if(btn){ btn.disabled = true; btn.textContent = "判断中…"; }
  outlinePanelMsg("正在判断最近正文是否推进到下一节点…");
  try{
    const recent = outlineRecentText(runId, nm);
    const prompt = RP_OUTLINE.buildJudgePrompt(proj.current, proj.next, recent);
    const resp = await RP_NET.complete({base: cfg.base, key: cfg.key, model: cfg.model},
      [{role: "user", content: prompt}], 0.2, null, {maxTokens: 256, tag: "outline_judge"});
    const dec = RP_OUTLINE.parseDecision(resp);
    if(dec === "推进"){
      const cur = RP_OUTLINE.advance(scope);
      outlinePanelRefresh(runId, nm, card, scope);
      outlinePanelMsg("判断：推进 → 已推进到第 " + cur + " 节点");
    }else if(dec === "未推进"){
      outlinePanelMsg("判断：未推进（保持当前节点）");
    }else{
      outlinePanelMsg("判断失败：模型返回无法识别为 推进/未推进");
    }
    return dec === "推进";
  }catch(e){
    outlinePanelMsg("判断失败：" + ((e && e.message) || e));
    return false;
  }finally{
    OUTLINE_GENERATING = false;
    if(btn){ btn.disabled = false; btn.textContent = label; }
  }
}
/* AI 生成大纲：读取最近正文 → buildCreationPrompt → RP_NET.complete → parseOutline，
 * 只把规范化候选填进 textarea（.value）并标「候选（未应用）」，绝不调用 applyDraft / 写存储；
 * 用户点 #outlineApply 才走 applyDraft 落盘。 */
async function outlineGenerate(runId, nm, card){
  if(!outlineGenAllowed(runId)){
    outlinePanelMsg("蒸馏 run 不支持生成面大纲（仅导入卡/自创卡可用）");
    return false;
  }
  if(OUTLINE_GENERATING) return false;
  const btn = document.getElementById("outlineGen");
  const ta = document.getElementById("outlineRaw");
  if(!btn || !ta) return false;
  const cfg = outlineGenCfg();
  if(!cfg.key || !cfg.base || !cfg.model){
    try{
      if(typeof llmNeedCfg === "function") llmNeedCfg("assist");
      else outlineGenToast("还没设置小助手模型，请去设置补地址、Key 和模型");
    }catch(e){ outlineGenToast("还没设置小助手模型，请去设置补地址、Key 和模型"); }
    outlinePanelMsg("还没设置小助手模型，请去设置补地址、Key 和模型");
    return false;
  }
  if(typeof RP_OUTLINE === "undefined" || !RP_OUTLINE
     || typeof RP_OUTLINE.buildCreationPrompt !== "function"
     || typeof RP_OUTLINE.parseOutline !== "function"
     || typeof RP_NET === "undefined" || !RP_NET || typeof RP_NET.complete !== "function"){
    outlinePanelMsg("生成失败：大纲或模型模块未加载");
    outlineGenToast("AI 生成大纲失败：模块未加载");
    return false;
  }
  const oldText = btn.textContent || "AI 生成大纲";
  OUTLINE_GENERATING = true;
  btn.disabled = true;
  btn.textContent = "生成中…";
  outlinePanelMsg("正在生成大纲候选…");
  try{
    const recent = outlineRecentText(runId, nm);
    const prompt = RP_OUTLINE.buildCreationPrompt(card || {}, recent);
    const messages = [{role: "user", content: prompt}];
    const resp = await RP_NET.complete(
      {base: cfg.base, key: cfg.key, model: cfg.model},
      messages,
      0.8, null, {maxTokens: 1600, tag: "outline_gen"});
    const respText = String(resp == null ? "" : resp).trim();
    if(!respText || respText === "(空回复)"){
      outlinePanelMsg("生成失败：模型返回为空，请稍后重试");
      outlineGenToast("AI 生成大纲失败：模型返回为空");
      return false;
    }
    const beats = RP_OUTLINE.parseOutline(resp);
    if(!beats || !beats.length){
      outlinePanelMsg("生成失败：解析失败，模型未返回有效 Beat/Scene 节点");
      outlineGenToast("AI 生成大纲失败：解析失败");
      return false;
    }
    let normalized = "";
    try{
      if(typeof RP_OUTLINE.serializeOutline === "function")
        normalized = RP_OUTLINE.serializeOutline(beats);
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    if(!normalized) normalized = respText;
    ta.value = normalized;
    try{ if(ta.setAttribute) ta.setAttribute("data-candidate", "1"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    OUTLINE_CANDIDATE = true;
    outlinePanelMsg("候选（未应用）：已生成 " + beats.length + " 个节点，检查修改后点「解析并应用」才会保存");
    outlineGenToast("大纲候选已生成（未保存），点「解析并应用」才会写入");
    return true;
  }catch(e){
    const msg = (e && e.message) ? String(e.message) : "未知错误";
    outlinePanelMsg("生成失败：" + msg);
    outlineGenToast("AI 生成大纲失败：" + msg);
    return false;
  }finally{
    OUTLINE_GENERATING = false;
    btn.disabled = !outlineGenAllowed(runId);
    btn.textContent = oldText;
  }
}
/* ============ 事件账本 · 刻度（手动捕获/了结/滚周期，不调用 LLM） ============ */
function ledgerScopeFor(card, runId, nm){
  const cname = (card && card.name) || nm || "";
  const rid = runId == null ? "imported" : runId;
  let chatMatch = true;
  try{
    if(typeof CHAT !== "undefined" && CHAT){
      if(CHAT.mode === "group" || CHAT.mode === "traverse") chatMatch = false;
      else chatMatch = String(CHAT.name || "") === String(cname) &&
        String(CHAT.runId || "imported") === String(rid);
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(chatMatch && typeof RP_VARS !== "undefined" && RP_VARS &&
       typeof RP_VARS.scopeFor === "function"){
      const vs = String(RP_VARS.scopeFor(card || {name: cname}, {runId: rid, name: cname}) || "");
      const vm = vs.match(/^nd_rp_vars_v1::(.*)$/);
      if(vm){
        const rest = vm[1], sep = rest.indexOf("::");
        if(sep >= 0 && typeof RP_LEDGER !== "undefined" && RP_LEDGER &&
           typeof RP_LEDGER.scopeKey === "function")
          return RP_LEDGER.scopeKey(rest.slice(0, sep), rest.slice(sep + 2));
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(typeof RP_LEDGER !== "undefined" && RP_LEDGER &&
       typeof RP_LEDGER.scopeKey === "function")
      return RP_LEDGER.scopeKey(rid, cname);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return "nd_rp_ledger_v1::" + String(rid) + "::" + String(cname);
}
function ledgerToday(){
  try{
    if(typeof CHAT !== "undefined" && CHAT){
      const t = CHAT.storyDate || (CHAT.temporal && CHAT.temporal.date) || CHAT.date;
      if(t != null){
        const s = String(t).trim();
        if(s){
          if(typeof RP_LEDGER !== "undefined" && RP_LEDGER &&
             typeof RP_LEDGER.parseDate === "function"){
            const p = RP_LEDGER.parseDate(s);
            if(p) return p;
          }
          const m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
          if(m){
            const mo = +m[2], dd = +m[3];
            return m[1] + "-" + (mo < 10 ? "0" + mo : mo) + "-" + (dd < 10 ? "0" + dd : dd);
          }
          return s;
        }
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  const d = new Date();
  const pad = n => n < 10 ? "0" + n : String(n);
  return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate());
}
function ledgerSortedActive(ledger){
  if(typeof RP_LEDGER === "undefined" || !RP_LEDGER ||
     typeof RP_LEDGER.activeItems !== "function") return [];
  return RP_LEDGER.activeItems(ledger).slice().sort((a, b)=>{
    const da = a && a.到期锚 ? String(a.到期锚) : "";
    const db = b && b.到期锚 ? String(b.到期锚) : "";
    if(da && db && da !== db) return da < db ? -1 : 1;
    if(da && !db) return -1;
    if(!da && db) return 1;
    const ta = String((a && (a.updatedAt || a.createdAt)) || "");
    const tb = String((b && (b.updatedAt || b.createdAt)) || "");
    if(ta === tb) return 0;
    return ta < tb ? 1 : -1;
  });
}
function ledgerMetaHTML(ledger, today){
  if(typeof RP_LEDGER === "undefined" || !RP_LEDGER) return "事件账本模块未加载";
  const active = ledgerSortedActive(ledger);
  if(!active.length) return "进行中 0 条";
  let due = 0;
  try{
    const day = String(today || "");
    active.forEach(it=>{
      if(it && it.到期锚 && typeof RP_LEDGER.parseDate === "function" &&
         typeof RP_LEDGER.diffDays === "function"){
        if(RP_LEDGER.parseDate(it.到期锚) && day &&
           RP_LEDGER.diffDays(day, it.到期锚) >= 0) due++;
      }
    });
  }catch(e){ due = 0; }
  return "进行中 " + active.length + " 条" + (due ? " · 已到期 " + due + " 条" : "");
}
function ledgerListHTML(ledger, today){
  if(typeof RP_LEDGER === "undefined" || !RP_LEDGER)
    return `<div class="empty">事件账本模块未加载</div>`;
  const active = ledgerSortedActive(ledger);
  if(!active.length)
    return `<div class="empty">还没有进行中的事件<br><span style="font-size:calc(12px * var(--fs))">粘贴「事由|类型|牵扯|标签|现状」捕获行后点「解析并加入」。注入 prompt 的只有进行中的条目。</span></div>`;
  return active.map(it=>{
    const id = String((it && it.id) || "");
    const type = String((it && it.类型) || "");
    const cause = String((it && it.事由) || "");
    const status = String((it && it.现状) || "");
    const due = String((it && it.到期锚) || "");
    const age = (typeof RP_LEDGER.ageDays === "function") ? RP_LEDGER.ageDays(it, today) : 0;
    return `<div class="card">`
      + `<div class="name" style="font-size:calc(14px * var(--fs))">${esc(id)} <span class="badge">${esc(type)}</span></div>`
      + `<div class="kvline"><b>事由</b>：${esc(cause)}</div>`
      + `<div class="kvline"><b>现状</b>：${esc(status)}</div>`
      + `<div class="meta">到期锚：${esc(due || "无")} · 已过 ${esc(String(age))} 天</div>`
      + `<div class="btnrow" style="margin-top:8px">`
      + `<button class="btn ghost" type="button" data-ledger-act="close" data-id="${esc(id)}">了结</button>`
      + `<button class="btn ghost" type="button" data-ledger-act="roll" data-id="${esc(id)}">滚周期</button>`
      + `</div></div>`;
  }).join("");
}
function ledgerPanelMsg(msg){
  const el = document.getElementById("ledgerMsg");
  if(el) el.textContent = msg || "";
}
function ledgerPanelRefresh(runId, nm, card, scope){
  if(typeof RP_LEDGER === "undefined" || !RP_LEDGER) return null;
  const sc = scope || ledgerScopeFor(card, runId, nm);
  const led = RP_LEDGER.load(sc);
  const today = ledgerToday();
  const metaEl = document.getElementById("ledgerMeta");
  const listEl = document.getElementById("ledgerList");
  if(metaEl) metaEl.textContent = ledgerMetaHTML(led, today);
  if(listEl) listEl.innerHTML = ledgerListHTML(led, today);
  return led;
}
function ledgerPanelBind(runId, nm, card){
  if(typeof RP_LEDGER === "undefined" || !RP_LEDGER) return;
  const scope = ledgerScopeFor(card, runId, nm);
  const applyBtn = document.getElementById("ledgerApply");
  if(applyBtn) applyBtn.addEventListener("click", ()=>{
    const ta = document.getElementById("ledgerRaw");
    const raw = ta ? ta.value : "";
    let records = [];
    try{ records = RP_LEDGER.parseCapture(raw); }catch(e){ records = []; }
    if(!records || !records.length){
      ledgerPanelMsg("解析失败：需为 事由|类型|牵扯|标签|现状 五栏，类型限 持续状态/约定待办/周期");
      return;
    }
    const today = ledgerToday();
    const led = RP_LEDGER.load(scope);
    const before = ((led && Array.isArray(led.items)) ? led.items.length : 0);
    const next = RP_LEDGER.applyCapture(led, records, {today: today});
    RP_LEDGER.save(scope, next);
    if(ta) ta.value = "";
    ledgerPanelRefresh(runId, nm, card, scope);
    const added = (((next && Array.isArray(next.items)) ? next.items.length : 0) - before);
    ledgerPanelMsg(added > 0 ? "已加入 " + added + " 条" : "解析成功，但条目已存在或未新增");
  });
  const listEl = document.getElementById("ledgerList");
  if(listEl) listEl.addEventListener("click", (ev)=>{
    const btn = (ev && ev.target && typeof ev.target.closest === "function")
      ? ev.target.closest("button[data-ledger-act]") : null;
    if(!btn) return;
    const id = String(btn.getAttribute("data-id") || "");
    const act = String(btn.getAttribute("data-ledger-act") || "");
    if(!id) return;
    const today = ledgerToday();
    const led = RP_LEDGER.load(scope);
    const active = RP_LEDGER.activeItems(led) || [];
    const item = active.find(x=>String((x && x.id) || "") === id);
    if(!item){ ledgerPanelMsg("条目不存在或已了结：" + id); return; }
    if(act === "roll"){
      const hasCycle = item.周期长度 != null && Number(item.周期长度) > 0;
      const hasAnchor = !!item.到期锚 && typeof RP_LEDGER.parseDate === "function" &&
        !!RP_LEDGER.parseDate(item.到期锚);
      if(!hasCycle || !hasAnchor){
        ledgerPanelMsg("滚周期需要条目带周期长度与到期锚");
        return;
      }
    }
    const action = act === "close" ? "了结" : (act === "roll" ? "滚周期" : "");
    if(!action) return;
    const next = RP_LEDGER.applyJudge(led, {status: "ok",
      changes: [{id: id, 现状: String(item.现状 || ""), 动作: action}]}, today);
    RP_LEDGER.save(scope, next);
    ledgerPanelRefresh(runId, nm, card, scope);
    ledgerPanelMsg(action === "了结" ? ("已了结 " + id) : ("已滚周期 " + id));
  });
}
/* ============ 历法 · 轴（手动设锚/推进/解析历法与节日，不调用 LLM） ============ */
function calendarScopeFor(card, runId, nm){
  const cname = (card && card.name) || nm || "";
  const rid = runId == null ? "imported" : runId;
  let chatMatch = true;
  try{
    if(typeof CHAT !== "undefined" && CHAT){
      if(CHAT.mode === "group" || CHAT.mode === "traverse") chatMatch = false;
      else chatMatch = String(CHAT.name || "") === String(cname) &&
        String(CHAT.runId || "imported") === String(rid);
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(chatMatch && typeof RP_VARS !== "undefined" && RP_VARS &&
       typeof RP_VARS.scopeFor === "function"){
      const vs = String(RP_VARS.scopeFor(card || {name: cname}, {runId: rid, name: cname}) || "");
      const vm = vs.match(/^nd_rp_vars_v1::(.*)$/);
      if(vm){
        const rest = vm[1], sep = rest.indexOf("::");
        if(sep >= 0 && typeof RP_CALENDAR !== "undefined" && RP_CALENDAR &&
           typeof RP_CALENDAR.scopeKey === "function")
          return RP_CALENDAR.scopeKey(rest.slice(0, sep), rest.slice(sep + 2));
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(typeof RP_CALENDAR !== "undefined" && RP_CALENDAR &&
       typeof RP_CALENDAR.scopeKey === "function")
      return RP_CALENDAR.scopeKey(rid, cname);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return "nd_rp_calendar_v1::" + String(rid) + "::" + String(cname);
}
const CAL_WEEKDAYS = ["日","一","二","三","四","五","六"];
function calPad2(n){ n = Number(n) || 0; return n < 10 ? "0" + n : String(n); }
function calYMD(d){
  if(!d || typeof d !== "object") return "";
  const y = Number(d.year) || 0, m = Number(d.month) || 0, dd = Number(d.day) || 0;
  const ys = y >= 1000 ? String(y) : ("0000" + String(y)).slice(-4);
  return ys + "-" + calPad2(m) + "-" + calPad2(dd);
}
function calendarWeekdayText(d){
  try{
    if(typeof RP_CALENDAR !== "undefined" && RP_CALENDAR &&
       typeof RP_CALENDAR.weekday === "function"){
      const w = RP_CALENDAR.weekday(d);
      if(w >= 0 && w < 7) return "星期" + CAL_WEEKDAYS[w];
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return "";
}
function calendarMetaHTML(state){
  if(typeof RP_CALENDAR === "undefined" || !RP_CALENDAR) return "历法模块未加载";
  const cal = (state && state.calendar) || RP_CALENDAR.defaultCalendar();
  const months = Array.isArray(cal.months) ? cal.months : [];
  const total = months.reduce((s, m)=>s + (Number(m && m.days) || 0), 0);
  return "纪年：" + String(cal.era || "无") + " · 月数 " + months.length + " · 总天数 " + total;
}
function calendarAnchorText(state){
  if(typeof RP_CALENDAR === "undefined" || !RP_CALENDAR) return "历法模块未加载";
  const a = state && state.anchor;
  if(!a) return "尚未设置日期锚（未设锚时不注入 prompt）";
  const wd = calendarWeekdayText(a);
  return "当前日期锚：" + calYMD(a) + (wd ? " · " + wd : "");
}
function calendarUpcomingHTML(state){
  if(typeof RP_CALENDAR === "undefined" || !RP_CALENDAR)
    return `<div class="empty">历法模块未加载</div>`;
  const anchor = state && state.anchor;
  if(!anchor)
    return `<div class="empty">设置日期锚后显示未来 7 天内的节日与纪念日</div>`;
  const cal = state && state.calendar ? state.calendar : RP_CALENDAR.defaultCalendar();
  const almanacs = (state && Array.isArray(state.almanacs)) ? state.almanacs : [];
  let up = [];
  try{ up = RP_CALENDAR.upcomingAlmanacs(cal, almanacs, anchor, 7); }catch(e){ up = []; }
  if(!up || !up.length)
    return `<div class="empty">未来 7 天没有节日或纪念日</div>`;
  return up.map(it=>{
    const name = String((it && it.name) || "未命名");
    const type = String((it && it.type) || "");
    const days = Number(it && it.days) || 0;
    const when = days === 0 ? "今天" : "还有 " + days + " 天";
    const disp = String((it && it.displayDate) || "");
    const note = String((it && it.note) || "");
    return `<div class="card"><div class="name" style="font-size:calc(14px * var(--fs))">${esc(name)} <span class="badge">${esc(type)}</span></div>`
      + `<div class="meta">${esc(when)}${disp ? " · " + esc(disp) : ""}</div>`
      + (note ? `<div class="kvline">${esc(note)}</div>` : "") + `</div>`;
  }).join("");
}
function calendarPanelMsg(msg){
  const el = document.getElementById("calendarMsg");
  if(el) el.textContent = msg || "";
}
function calendarPanelRefresh(runId, nm, card, scope){
  if(typeof RP_CALENDAR === "undefined" || !RP_CALENDAR) return null;
  const sc = scope || calendarScopeFor(card, runId, nm);
  const st = RP_CALENDAR.load(sc);
  const metaEl = document.getElementById("calendarMeta");
  const anchorEl = document.getElementById("calendarAnchor");
  const upEl = document.getElementById("calendarUpcoming");
  if(metaEl) metaEl.textContent = calendarMetaHTML(st);
  if(anchorEl) anchorEl.textContent = calendarAnchorText(st);
  if(upEl) upEl.innerHTML = calendarUpcomingHTML(st);
  return st;
}
function calendarPanelBind(runId, nm, card){
  if(typeof RP_CALENDAR === "undefined" || !RP_CALENDAR) return;
  const scope = calendarScopeFor(card, runId, nm);
  calendarPanelRefresh(runId, nm, card, scope);
  const setBtn = document.getElementById("calendarSetAnchor");
  const prevBtn = document.getElementById("calendarPrev");
  const nextBtn = document.getElementById("calendarNext");
  const applyBtn = document.getElementById("calendarApply");
  if(setBtn) setBtn.addEventListener("click", ()=>{
    const input = document.getElementById("calendarDate");
    const raw = input ? String(input.value || "").trim() : "";
    if(!raw){ calendarPanelMsg("请输入日期（YYYY-MM-DD）"); return; }
    let date = null;
    try{ date = RP_CALENDAR.parseDateString(RP_CALENDAR.load(scope).calendar, raw); }catch(e){ date = null; }
    if(!date){
      calendarPanelMsg("日期非法：请输入符合当前历法的 YYYY-MM-DD");
      return;
    }
    RP_CALENDAR.setAnchor(scope, date);
    calendarPanelRefresh(runId, nm, card, scope);
    calendarPanelMsg("已设置日期锚：" + calYMD(date));
  });
  if(prevBtn) prevBtn.addEventListener("click", ()=>{
    const next = RP_CALENDAR.advanceAnchor(scope, -1);
    if(!next){ calendarPanelMsg("尚未设置日期锚，无法回退"); return; }
    calendarPanelRefresh(runId, nm, card, scope);
    calendarPanelMsg("已回退到 " + calYMD(next));
  });
  if(nextBtn) nextBtn.addEventListener("click", ()=>{
    const next = RP_CALENDAR.advanceAnchor(scope, 1);
    if(!next){ calendarPanelMsg("尚未设置日期锚，无法推进"); return; }
    calendarPanelRefresh(runId, nm, card, scope);
    calendarPanelMsg("已推进到 " + calYMD(next));
    try{
      _plBgAfterDayAdvance(1, "time_advance",
        "calendar:" + String(scope || "") + ":" + String(calYMD(next)));
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  });
  if(applyBtn) applyBtn.addEventListener("click", ()=>{
    const ta = document.getElementById("calendarRaw");
    const raw = ta ? ta.value : "";
    let parsed = null;
    try{ parsed = RP_CALENDAR.parseCalendarResponse(raw); }catch(e){ parsed = null; }
    if(!parsed){
      calendarPanelMsg("解析失败：需粘贴 <era_widget> 或 <almanac_widget>");
      return;
    }
    const st = RP_CALENDAR.load(scope);
    let msg = "";
    if(parsed.calendar){
      st.calendar = parsed.calendar;
      msg = "已应用历法：" + String(parsed.calendar.era || "未命名纪年");
    }
    if(parsed.almanacs && Array.isArray(parsed.almanacs)){
      const list = Array.isArray(st.almanacs) ? st.almanacs.slice() : [];
      let added = 0, updated = 0;
      parsed.almanacs.forEach(it=>{
        if(!it) return;
        /* 去重：同 name + type + month + day 视为同一条；已存在则整条更新（含 days/displayDate/note），
         * 不存在则追加。 */
        const idx = list.findIndex(x=>x && String(x.name || "") === String(it.name || "") &&
          String(x.type || "") === String(it.type || "") &&
          Number(x.month) === Number(it.month) && Number(x.day) === Number(it.day));
        if(idx >= 0){ list[idx] = it; updated++; }
        else { list.push(it); added++; }
      });
      st.almanacs = list;
      const amsg = parsed.almanacs.length
        ? ("；节日 " + parsed.almanacs.length + " 条（新增 " + added + "，更新 " + updated + "）")
        : "；未解析到合法节日条目" + (parsed.almanacs.invalid ? "（非法 " + parsed.almanacs.invalid + " 条）" : "");
      msg += amsg;
    }
    RP_CALENDAR.save(scope, st);
    if(ta) ta.value = "";
    calendarPanelRefresh(runId, nm, card, scope);
    calendarPanelMsg(msg || "已应用");
  });
}
/* ============ 写作规则（RP_RULES 写作规则库：手动新增/编辑/启停/删除，不调模型） ============ */
function rulesScopeFor(card, runId, nm){
  const cname = (card && card.name) || nm || "";
  const rid = runId == null ? "imported" : runId;
  /* 与 outline/ledger/calendar 同风格：当前 CHAT 与本卡一致时走 RP_VARS.scopeFor
   * 再把 vars 前缀换成 rules 前缀；否则按本卡 runId/name 生成，保证与 prompt 同 key。 */
  let chatMatch = true;
  try{
    if(typeof CHAT !== "undefined" && CHAT){
      if(CHAT.mode === "group" || CHAT.mode === "traverse") chatMatch = false;
      else chatMatch = String(CHAT.name || "") === String(cname) &&
        String(CHAT.runId || "imported") === String(rid);
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(chatMatch && typeof RP_VARS !== "undefined" && RP_VARS &&
       typeof RP_VARS.scopeFor === "function"){
      const vs = String(RP_VARS.scopeFor(card || {name: cname}, {runId: rid, name: cname}) || "");
      const vm = vs.match(/^nd_rp_vars_v1::(.*)$/);
      if(vm){
        const rest = vm[1], sep = rest.indexOf("::");
        if(sep >= 0 && typeof RP_RULES !== "undefined" && RP_RULES &&
           typeof RP_RULES.scopeKey === "function")
          return RP_RULES.scopeKey(rest.slice(0, sep), rest.slice(sep + 2));
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(typeof RP_RULES !== "undefined" && RP_RULES &&
       typeof RP_RULES.scopeKey === "function")
      return RP_RULES.scopeKey(rid, cname);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return "nd_rp_rules_v1::" + String(rid) + "::" + String(cname);
}
function rulesTypeLabel(type){
  if(type === "style") return "文风";
  if(type === "restriction") return "限制";
  return "其他";
}
function rulesPositionLabel(pos){
  if(pos === "before") return "before（前置）";
  if(pos === "prompt") return "prompt（系统提示）";
  if(pos === "chat") return "chat（对话末尾）";
  return String(pos || "");
}
function rulesSummary(text){
  const t = String(text == null ? "" : text).replace(/\s+/g, " ").trim();
  if(!t) return "（无内容）";
  return t.length > 60 ? t.slice(0, 60) + "…" : t;
}
function rulesPlansScopeFor(scope){
  const s = String(scope == null ? "" : scope);
  if(s === "global" || s === "nd_rp_rules_v1::global") return "global";
  return s;
}
function rulesCharacterKeyForScope(scope){
  /* 与 prompt 的 _rulesCharacterKey 同口径：去掉 nd_rp_rules_v1:: 前缀即 runId::name
   * （即 prompt 传给 resolveRules 的 characterKey）。 */
  const s = String(scope == null ? "" : scope);
  const prefix = "nd_rp_rules_v1::";
  return s.indexOf(prefix) === 0 ? s.slice(prefix.length) : s;
}
function rulesInstructionModeLabel(mode){
  if(mode === "always") return "常开";
  if(mode === "once") return "临时一轮";
  return "关闭";
}
function rulesAvailablePlanRules(st, gst){
  const out = [], seen = {};
  const addList = (list, label)=>{
    (Array.isArray(list) ? list : []).forEach(r=>{
      if(!r || typeof r !== "object") return;
      const rid = String(r.id || "");
      if(!rid || seen[rid]) return;
      seen[rid] = true;
      out.push({
        id: rid,
        name: String(r.name || "未命名规则"),
        type: String(r.type || "other"),
        enabled: !!r.enabled,
        scopeLabel: label
      });
    });
  };
  addList(st && st.rules, "当前 scope");
  addList(gst && gst.rules, "global");
  return out;
}
function rulesPlanRuleChoicesHTML(available){
  const list = Array.isArray(available) ? available : [];
  if(!list.length)
    return `<div class="hint">当前 scope 与 global 还没有规则；请先在上方添加规则，再选择加入方案。</div>`;
  return list.map(r=>{
    const rid = String(r.id || "");
    const rname = String(r.name || "未命名规则");
    const rtype = String(r.type || "other");
    const rscope = String(r.scopeLabel || "");
    const ren = !!r.enabled;
    return `<label class="rules-plan-rule"><input type="checkbox" data-rule-plan-rule="1" value="${esc(rid)}">`
      + `<span>${esc(rname)} <span class="badge">${esc(rulesTypeLabel(rtype))}</span> <span class="badge">${esc(ren ? "已启用" : "已停用")}</span> <span class="dim">${esc(rscope)}</span></span></label>`;
  }).join("");
}
function rulesPlansHTML(plans, scope, charKey){
  if(typeof RP_RULES === "undefined" || !RP_RULES)
    return `<div class="empty">写作规则模块未加载</div>`;
  const list = Array.isArray(plans) ? plans : [];
  if(!list.length)
    return `<div class="empty">当前 scope 还没有资料方案；新建方案后可按角色绑定或设为默认。</div>`;
  return list.map(p=>{
    if(!p || typeof p !== "object") return "";
    const pid = String(p.id || "");
    const pname = String(p.name || "");
    const ruleIds = Array.isArray(p.ruleIds) ? p.ruleIds : [];
    const isDefault = !!p.enabledByDefault;
    const bound = Array.isArray(p.boundCharacterKeys) ? p.boundCharacterKeys.map(x=>String(x)) : [];
    const isBound = !!charKey && bound.indexOf(charKey) >= 0;
    const boundText = bound.length ? bound.join("、") : "（未绑定角色）";
    return `<div class="card rules-plan-item" data-rule-plan-card="1" data-id="${esc(pid)}" data-scope="${esc(scope)}">`
      + `<div class="name" style="font-size:calc(14px * var(--fs))">${esc(pname || "未命名方案")} <span class="badge">${esc(isDefault ? "默认" : "非默认")}</span> <span class="badge">${esc(isBound ? "已绑定当前角色" : "未绑定当前角色")}</span></div>`
      + `<div class="meta">规则数：${esc(String(ruleIds.length))} · 当前角色键：${esc(charKey || "（无）")}</div>`
      + `<div class="kvline"><b>绑定角色</b>：${esc(boundText)}</div>`
      + `<div class="btnrow" style="margin-top:8px">`
      + `<button class="btn ghost" type="button" data-rules-plan-act="default" data-id="${esc(pid)}" data-scope="${esc(scope)}">${esc(isDefault ? "取消默认" : "设为默认")}</button>`
      + `<button class="btn ghost" type="button" data-rules-plan-act="bind" data-id="${esc(pid)}" data-scope="${esc(scope)}">${esc(isBound ? "解除绑定当前角色" : "绑定当前角色")}</button>`
      + `<button class="btn ghost" type="button" data-rules-plan-act="delete" data-id="${esc(pid)}" data-scope="${esc(scope)}" data-label="${esc(pname || pid)}">删除方案</button>`
      + `</div></div>`;
  }).join("");
}
function rulesQuickHTML(st, scope){
  if(typeof RP_RULES === "undefined" || !RP_RULES)
    return `<div class="empty">写作规则模块未加载</div>`;
  const list = (st && Array.isArray(st.quickInstructions)) ? st.quickInstructions : [];
  if(!list.length)
    return `<div class="empty">当前 scope 还没有快捷指令</div>`;
  const pendingIds = (st && Array.isArray(st.pendingInstructionIds)) ? st.pendingInstructionIds : [];
  return list.map(q=>{
    if(!q || typeof q !== "object") return "";
    const qid = String(q.id || "");
    const qname = String(q.name || "");
    const qcontent = String(q.content || "");
    let mode = "off";
    try{ mode = String(RP_RULES.instructionMode(st, qid) || "off"); }
    catch(e){ mode = pendingIds.indexOf(qid) >= 0 ? "once" : "off"; }
    if(["off", "once", "always"].indexOf(mode) < 0) mode = "off";
    const modeLabel = rulesInstructionModeLabel(mode);
    const pending = mode === "once";
    /* 临时一轮在下一轮生成开始后被消费（pendingInstructionIds）；本面板只展示状态，
     * 不写聊天记录、不改变发送/消费逻辑。 */
    return `<div class="card rules-quick-item" data-rule-quick-card="1" data-id="${esc(qid)}" data-scope="${esc(scope)}">`
      + `<div class="name" style="font-size:calc(14px * var(--fs))">${esc(qname || "未命名指令")} <span class="badge">${esc(modeLabel)}</span>`
      + (pending ? ` <span class="badge">待下一轮消费</span>` : "")
      + `</div>`
      + `<div class="kvline"><b>内容</b>：${esc(qcontent || "（无内容）")}</div>`
      + `<div class="field"><label>模式</label><select data-rule-quick-field="mode" data-id="${esc(qid)}" data-scope="${esc(scope)}">`
      + `<option value="off"${esc(mode === "off" ? " selected" : "")}>关闭</option>`
      + `<option value="once"${esc(mode === "once" ? " selected" : "")}>临时一轮</option>`
      + `<option value="always"${esc(mode === "always" ? " selected" : "")}>常开</option>`
      + `</select></div>`
      + `<div class="btnrow" style="margin-top:8px">`
      + `<button class="btn ghost" type="button" data-rules-quick-act="delete" data-id="${esc(qid)}" data-scope="${esc(scope)}" data-label="${esc(qname || qid)}">删除指令</button>`
      + `</div></div>`;
  }).join("");
}
function rulesMetaHTML(st, gst){
  if(typeof RP_RULES === "undefined" || !RP_RULES) return "写作规则模块未加载";
  const curList = (st && Array.isArray(st.rules)) ? st.rules : [];
  const globList = (gst && Array.isArray(gst.rules)) ? gst.rules : [];
  const curOn = curList.filter(r=>r && r.enabled).length;
  const globOn = globList.filter(r=>r && r.enabled).length;
  return "当前 scope " + curList.length + " 条（启用 " + curOn + "） · global "
    + globList.length + " 条（启用 " + globOn + "）";
}
function rulesBuiltinPacksHTML(scope){
  /* 内置规则包小区：按钮「导入 GM 叙事协议」等文案由 package.name 生成。 */
  if(typeof RP_RULES === "undefined" || !RP_RULES)
    return `<div class="empty">写作规则模块未加载</div>`;
  let packs = [];
  try{
    if(typeof RP_RULES.listBuiltinPacks === "function")
      packs = RP_RULES.listBuiltinPacks() || [];
  }catch(e){ packs = []; console.warn('[fusheng]', e && e.message || e); }
  const list = Array.isArray(packs) ? packs : [];
  if(!list.length) return `<div class="empty">没有可导入的内置规则包</div>`;
  return list.map(p=>{
    if(!p || typeof p !== "object") return "";
    const pid = String(p.id || "");
    if(!pid) return "";
    const pname = String(p.name || pid);
    const prules = Array.isArray(p.rules) ? p.rules : [];
    const desc = String(p.description || "");
    return `<div class="card rules-pack-item" data-rule-pack-card="1" data-pack-id="${esc(pid)}">`
      + `<div class="name" style="font-size:calc(14px * var(--fs))">${esc(pname)} <span class="badge">规则数 ${esc(String(prules.length))}</span></div>`
      + (desc ? `<div class="meta">${esc(desc)}</div>` : "")
      + `<div class="btnrow" style="margin-top:8px">`
      + `<button class="btn" type="button" data-rules-pack-act="import" data-pack-id="${esc(pid)}" data-scope="${esc(scope)}">${esc("导入 " + pname)}</button>`
      + `</div></div>`;
  }).join("");
}
function rulesListHTML(st, scope, label){
  if(typeof RP_RULES === "undefined" || !RP_RULES)
    return `<div class="empty">写作规则模块未加载</div>`;
  const list = (st && Array.isArray(st.rules)) ? st.rules : [];
  if(!list.length)
    return `<div class="empty">${esc(label || "当前 scope")} 还没有写作规则</div>`;
  return list.map(r=>{
    const id = String((r && r.id) || "");
    const name = String((r && r.name) || "");
    const type = String((r && r.type) || "other");
    const content = String((r && r.content) || "");
    const pos = String((r && r.position) || "before");
    const role = String((r && r.role) || "system");
    const enabled = !!(r && r.enabled);
    const depth = Number((r && r.depth) || 0);
    let aq = "";
    try{ aq = (typeof RP_RULES.renderAutoQuestion === "function") ? String(RP_RULES.renderAutoQuestion(r) || "") : ""; }
    catch(e){ aq = ""; }
    return `<div class="card rules-item" data-rule-card="1" data-id="${esc(id)}" data-scope="${esc(scope)}">`
      + `<div class="name" style="font-size:calc(14px * var(--fs))">${esc(name || "未命名规则")} <span class="badge">${esc(rulesTypeLabel(type))}</span> <span class="badge">${esc(enabled ? "已启用" : "已停用")}</span></div>`
      + `<div class="meta">注入位置：${esc(rulesPositionLabel(pos))} · 角色：${esc(role)} · depth：${esc(String(depth))}</div>`
      + `<div class="kvline"><b>摘要</b>：${esc(rulesSummary(content))}</div>`
      + `<div class="field"><label>名称</label><input type="text" maxlength="80" data-rule-field="name" value="${esc(name)}"></div>`
      + `<div class="field"><label>类型</label><select data-rule-field="type">`
      + `<option value="style"${esc(type === "style" ? " selected" : "")}>文风（style）</option>`
      + `<option value="restriction"${esc(type === "restriction" ? " selected" : "")}>限制（restriction）</option>`
      + `<option value="other"${esc(type === "other" ? " selected" : "")}>其他（other）</option>`
      + `</select></div>`
      + `<div class="field"><label>内容</label><textarea rows="3" data-rule-field="content">${esc(content)}</textarea></div>`
      + `<div class="field"><label>插入位置</label><select data-rule-field="position">`
      + `<option value="before"${esc(pos === "before" ? " selected" : "")}>before（前置）</option>`
      + `<option value="prompt"${esc(pos === "prompt" ? " selected" : "")}>prompt（系统提示）</option>`
      + `<option value="chat"${esc(pos === "chat" ? " selected" : "")}>chat（对话末尾）</option>`
      + `</select></div>`
      + `<div class="field"><label>角色</label><select data-rule-field="role">`
      + `<option value="system"${esc(role === "system" ? " selected" : "")}>system</option>`
      + `<option value="user"${esc(role === "user" ? " selected" : "")}>user</option>`
      + `<option value="assistant"${esc(role === "assistant" ? " selected" : "")}>assistant</option>`
      + `</select></div>`
      + `<div class="field"><label>depth</label><input type="number" min="0" max="999" step="1" data-rule-field="depth" value="${esc(String(depth))}"></div>`
      + `<div class="field"><label><input type="checkbox" data-rule-field="enabled"${esc(enabled ? " checked" : "")}> 启用</label></div>`
      + (aq ? `<div class="hint">自检问题（只读）：${esc(aq)}</div>` : "")
      + `<div class="btnrow" style="margin-top:8px">`
      + `<button class="btn" type="button" data-rules-act="save" data-id="${esc(id)}" data-scope="${esc(scope)}">保存修改</button>`
      + `<button class="btn ghost" type="button" data-rules-act="toggle" data-id="${esc(id)}" data-scope="${esc(scope)}">${esc(enabled ? "停用" : "启用")}</button>`
      + `<button class="btn ghost" type="button" data-rules-act="delete" data-id="${esc(id)}" data-scope="${esc(scope)}">删除</button>`
      + `</div></div>`;
  }).join("");
}
function rulesPanelMsg(msg){
  const el = document.getElementById("rulesMsg");
  if(el) el.textContent = msg || "";
}
function rulesPanelRefresh(runId, nm, card, scope){
  if(typeof RP_RULES === "undefined" || !RP_RULES) return null;
  try{
    const sc = scope || rulesScopeFor(card, runId, nm);
    const st = RP_RULES.load(sc);
    const isGlobal = String(sc) === "global" || String(sc) === "nd_rp_rules_v1::global";
    const gst = isGlobal ? st : RP_RULES.load("global");
    const metaEl = document.getElementById("rulesMeta");
    const listEl = document.getElementById("rulesList");
    const globalEl = document.getElementById("rulesGlobalList");
    const hintEl = document.getElementById("rulesGlobalHint");
    if(metaEl) metaEl.textContent = rulesMetaHTML(st, gst);
    const packEl = document.getElementById("rulesPackList");
    if(packEl) packEl.innerHTML = rulesBuiltinPacksHTML(sc);
    if(listEl) listEl.innerHTML = rulesListHTML(st, sc, "当前 scope");
    if(globalEl) globalEl.innerHTML = isGlobal ? "" : rulesListHTML(gst, "global", "global");
    if(hintEl){
      hintEl.textContent = isGlobal ? "当前就是 global scope。"
        : "当前 scope 没有可用规则时，prompt 会回落读取 global 规则（不合并）。";
    }
    const planScope = rulesPlansScopeFor(sc);
    const charKey = rulesCharacterKeyForScope(sc);
    let plans = [];
    try{
      if(typeof RP_RULES.loadPlans === "function") plans = RP_RULES.loadPlans(planScope) || [];
    }catch(e){ plans = []; console.warn('[fusheng]', e && e.message || e); }
    const plansEl = document.getElementById("rulesPlansList");
    const planRulesEl = document.getElementById("rulesPlanRules");
    const quickEl = document.getElementById("rulesQuickList");
    if(plansEl) plansEl.innerHTML = rulesPlansHTML(plans, planScope, charKey);
    if(planRulesEl) planRulesEl.innerHTML = rulesPlanRuleChoicesHTML(rulesAvailablePlanRules(st, gst));
    if(quickEl) quickEl.innerHTML = rulesQuickHTML(st, sc);
    return st;
  }catch(e){
    console.warn('[fusheng]', e && e.message || e);
    return null;
  }
}
function rulesFieldValue(cardEl, name){
  if(!cardEl || typeof cardEl.querySelector !== "function") return null;
  const el = cardEl.querySelector('[data-rule-field="' + name + '"]');
  if(!el) return null;
  if(name === "enabled") return !!el.checked;
  return el.value;
}
function rulesHandlePackClick(ev, currentScope, runId, nm, card){
  const btn = (ev && ev.target && typeof ev.target.closest === "function")
    ? ev.target.closest("button[data-rules-pack-act]") : null;
  if(!btn) return;
  const act = String(btn.getAttribute("data-rules-pack-act") || "");
  const packId = String(btn.getAttribute("data-pack-id") || "");
  const sc = String(btn.getAttribute("data-scope") || currentScope || "");
  if(act !== "import" || !packId || !sc) return;
  try{
    if(typeof RP_RULES.importBuiltinPack !== "function"){
      rulesPanelMsg("当前不支持导入内置规则包");
      return;
    }
    const st = RP_RULES.load(sc);
    const res = RP_RULES.importBuiltinPack(st, packId);
    if(!res || !res.state){ rulesPanelMsg("导入内置规则包失败"); return; }
    const next = res.state;
    try{ next.updatedAt = new Date().toISOString(); }catch(e){}
    RP_RULES.save(sc, next);
    rulesPanelRefresh(runId, nm, card, currentScope);
    const added = Array.isArray(res.added) ? res.added.length : 0;
    const skipped = Array.isArray(res.skipped) ? res.skipped.length : 0;
    rulesPanelMsg("已导入 " + added + " 条，跳过 " + skipped + " 条");
  }catch(e){
    console.warn('[fusheng]', e && e.message || e);
    rulesPanelMsg("导入内置规则包失败：" + (e && e.message || e));
  }
}
function rulesHandleListClick(ev, currentScope, runId, nm, card){
  const btn = (ev && ev.target && typeof ev.target.closest === "function")
    ? ev.target.closest("button[data-rules-act]") : null;
  if(!btn) return;
  const id = String(btn.getAttribute("data-id") || "");
  const act = String(btn.getAttribute("data-rules-act") || "");
  const sc = String(btn.getAttribute("data-scope") || currentScope || "");
  if(!id || !sc || !act) return;
  const st = RP_RULES.load(sc);
  const list = (st && Array.isArray(st.rules)) ? st.rules.slice() : [];
  const idx = list.findIndex(x=>x && String(x.id || "") === id);
  if(idx < 0){ rulesPanelMsg("规则不存在或已删除：" + id); return; }
  if(act === "toggle"){
    const old = list[idx];
    list[idx] = RP_RULES.normalizeRule(Object.assign({}, old, {enabled: !old.enabled}));
    st.rules = list;
    try{ st.updatedAt = new Date().toISOString(); }catch(e){}
    const saved = RP_RULES.save(sc, st);
    const cur = (saved && saved.rules) ? saved.rules.find(x=>x && x.id === id) : null;
    rulesPanelRefresh(runId, nm, card, currentScope);
    rulesPanelMsg((cur && cur.enabled ? "已启用规则：" : "已停用规则：") + ((cur && cur.name) || id));
    return;
  }
  if(act === "delete"){
    const oldName = String((list[idx] && list[idx].name) || id);
    st.rules = list.filter(x=>!(x && String(x.id || "") === id));
    try{ st.updatedAt = new Date().toISOString(); }catch(e){}
    RP_RULES.save(sc, st);
    rulesPanelRefresh(runId, nm, card, currentScope);
    rulesPanelMsg("已删除规则：" + oldName);
    return;
  }
  if(act === "save"){
    const cardEl = (typeof btn.closest === "function") ? btn.closest("[data-rule-card]") : null;
    const nameV = rulesFieldValue(cardEl, "name");
    const contentV = rulesFieldValue(cardEl, "content");
    if(nameV == null || !String(nameV).trim() || contentV == null || !String(contentV).trim()){
      rulesPanelMsg("规则名称和内容不能为空");
      return;
    }
    const old = list[idx];
    const next = Object.assign({}, old, {
      name: String(nameV).trim(),
      type: String(rulesFieldValue(cardEl, "type") || old.type || "other"),
      content: String(contentV),
      position: String(rulesFieldValue(cardEl, "position") || old.position || "before"),
      role: String(rulesFieldValue(cardEl, "role") || old.role || "system"),
      depth: Number(rulesFieldValue(cardEl, "depth")),
      enabled: rulesFieldValue(cardEl, "enabled") === true
    });
    list[idx] = RP_RULES.normalizeRule(next);
    st.rules = list;
    try{ st.updatedAt = new Date().toISOString(); }catch(e){}
    RP_RULES.save(sc, st);
    rulesPanelRefresh(runId, nm, card, currentScope);
    rulesPanelMsg("已保存规则：" + list[idx].name);
  }
}
function rulesHandlePlanClick(ev, currentScope, runId, nm, card){
  const btn = (ev && ev.target && typeof ev.target.closest === "function")
    ? ev.target.closest("button[data-rules-plan-act]") : null;
  if(!btn) return;
  const id = String(btn.getAttribute("data-id") || "");
  const act = String(btn.getAttribute("data-rules-plan-act") || "");
  const sc = String(btn.getAttribute("data-scope") || currentScope || "");
  if(!id || !sc || !act) return;
  try{
    const planScope = rulesPlansScopeFor(sc);
    const plans = (RP_RULES.loadPlans(planScope) || []).slice();
    const idx = plans.findIndex(x=>x && String(x.id || "") === id);
    if(idx < 0){ rulesPanelMsg("资料方案不存在或已删除：" + id); return; }
    const old = plans[idx];
    const oldName = String(old.name || id);
    if(act === "default"){
      const next = RP_RULES.normalizePlan(Object.assign({}, old, {enabledByDefault: !old.enabledByDefault}));
      plans[idx] = next;
      RP_RULES.savePlans(planScope, plans);
      rulesPanelRefresh(runId, nm, card, currentScope);
      rulesPanelMsg((next.enabledByDefault ? "已设为默认方案：" : "已取消默认方案：") + String(next.name || id));
      return;
    }
    if(act === "bind"){
      const key = rulesCharacterKeyForScope(sc);
      if(!key){ rulesPanelMsg("无法确定当前角色键，未绑定"); return; }
      const bound = Array.isArray(old.boundCharacterKeys) ? old.boundCharacterKeys.map(x=>String(x)) : [];
      const has = bound.indexOf(key) >= 0;
      const nextBound = has ? bound.filter(x=>x !== key) : bound.concat([key]);
      const next = RP_RULES.normalizePlan(Object.assign({}, old, {boundCharacterKeys: nextBound}));
      plans[idx] = next;
      RP_RULES.savePlans(planScope, plans);
      rulesPanelRefresh(runId, nm, card, currentScope);
      rulesPanelMsg((has ? "已解除绑定当前角色：" : "已绑定当前角色：") + String(next.name || id));
      return;
    }
    if(act === "delete"){
      if(btn.getAttribute("data-armed") !== "1"){
        btn.setAttribute("data-armed", "1");
        btn.textContent = "再点一次确认删除";
        rulesPanelMsg("再次点击删除按钮确认删除资料方案：" + oldName);
        return;
      }
      plans.splice(idx, 1);
      RP_RULES.savePlans(planScope, plans);
      rulesPanelRefresh(runId, nm, card, currentScope);
      rulesPanelMsg("已删除资料方案：" + oldName);
    }
  }catch(e){
    console.warn('[fusheng]', e && e.message || e);
    rulesPanelMsg("操作资料方案失败：" + (e && e.message || e));
  }
}
function rulesAddPlan(scope, runId, nm, card){
  const nameEl = document.getElementById("rulesPlanName");
  const defEl = document.getElementById("rulesPlanDefault");
  const rulesEl = document.getElementById("rulesPlanRules");
  const pname = nameEl ? String(nameEl.value || "").trim() : "";
  if(!pname){ rulesPanelMsg("请填写资料方案名称"); return; }
  const selected = [];
  try{
    if(rulesEl && typeof rulesEl.querySelectorAll === "function"){
      Array.prototype.forEach.call(rulesEl.querySelectorAll('input[data-rule-plan-rule="1"]'), cb=>{
        if(cb && cb.checked){
          const rid = String(cb.value || "");
          if(rid) selected.push(rid);
        }
      });
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    const planScope = rulesPlansScopeFor(scope);
    let plan = RP_RULES.createPlan(pname, {
      ruleIds: selected,
      enabledByDefault: !!(defEl && defEl.checked)
    });
    plan = RP_RULES.normalizePlan(plan);
    const plans = (RP_RULES.loadPlans(planScope) || []).slice();
    plans.push(plan);
    RP_RULES.savePlans(planScope, plans);
    if(nameEl) nameEl.value = "";
    if(defEl) defEl.checked = false;
    if(rulesEl && typeof rulesEl.querySelectorAll === "function"){
      Array.prototype.forEach.call(rulesEl.querySelectorAll('input[data-rule-plan-rule="1"]'), cb=>{
        if(cb) cb.checked = false;
      });
    }
    rulesPanelRefresh(runId, nm, card, scope);
    rulesPanelMsg("已创建资料方案：" + String(plan.name || pname));
  }catch(e){
    console.warn('[fusheng]', e && e.message || e);
    rulesPanelMsg("创建资料方案失败：" + (e && e.message || e));
  }
}
function rulesHandleQuickChange(ev, currentScope, runId, nm, card){
  const sel = (ev && ev.target && typeof ev.target.closest === "function")
    ? ev.target.closest('select[data-rule-quick-field="mode"]') : null;
  if(!sel) return;
  const id = String(sel.getAttribute("data-id") || "");
  const sc = String(sel.getAttribute("data-scope") || currentScope || "");
  const mode = String(sel.value || "off");
  if(!id || !sc) return;
  try{
    const st = RP_RULES.load(sc);
    const next = RP_RULES.setInstructionMode(st, id, mode);
    try{ next.updatedAt = new Date().toISOString(); }catch(e){}
    RP_RULES.save(sc, next);
    rulesPanelRefresh(runId, nm, card, currentScope);
    const q = (Array.isArray(next.quickInstructions) ? next.quickInstructions : [])
      .find(x=>x && String(x.id || "") === id);
    const curMode = RP_RULES.instructionMode(next, id);
    rulesPanelMsg("已更新快捷指令模式：" + String((q && q.name) || id) + " → " + rulesInstructionModeLabel(curMode));
  }catch(e){
    console.warn('[fusheng]', e && e.message || e);
    rulesPanelMsg("更新快捷指令模式失败：" + (e && e.message || e));
  }
}
function rulesHandleQuickClick(ev, currentScope, runId, nm, card){
  const btn = (ev && ev.target && typeof ev.target.closest === "function")
    ? ev.target.closest("button[data-rules-quick-act]") : null;
  if(!btn) return;
  const id = String(btn.getAttribute("data-id") || "");
  const act = String(btn.getAttribute("data-rules-quick-act") || "");
  const sc = String(btn.getAttribute("data-scope") || currentScope || "");
  if(!id || !sc || act !== "delete") return;
  try{
    const st = RP_RULES.load(sc);
    const list = Array.isArray(st.quickInstructions) ? st.quickInstructions.slice() : [];
    const idx = list.findIndex(x=>x && String(x.id || "") === id);
    if(idx < 0){ rulesPanelMsg("快捷指令不存在或已删除：" + id); return; }
    const oldName = String(list[idx].name || id);
    st.quickInstructions = list.filter(x=>!(x && String(x.id || "") === id));
    st.pendingInstructionIds = (Array.isArray(st.pendingInstructionIds) ? st.pendingInstructionIds : [])
      .filter(x=>String(x) !== id);
    st.persistentInstructionIds = (Array.isArray(st.persistentInstructionIds) ? st.persistentInstructionIds : [])
      .filter(x=>String(x) !== id);
    try{ st.updatedAt = new Date().toISOString(); }catch(e){}
    RP_RULES.save(sc, st);
    rulesPanelRefresh(runId, nm, card, currentScope);
    rulesPanelMsg("已删除快捷指令：" + oldName);
  }catch(e){
    console.warn('[fusheng]', e && e.message || e);
    rulesPanelMsg("删除快捷指令失败：" + (e && e.message || e));
  }
}
function rulesAddQuickInstruction(scope, runId, nm, card){
  const nameEl = document.getElementById("rulesQuickName");
  const contentEl = document.getElementById("rulesQuickContent");
  const qname = nameEl ? String(nameEl.value || "").trim() : "";
  const qcontent = contentEl ? String(contentEl.value || "") : "";
  if(!qname || !qcontent.trim()){ rulesPanelMsg("快捷指令名称和内容不能为空"); return; }
  try{
    const norm = RP_RULES.normalizeState({quickInstructions: [{name: qname, content: qcontent}]});
    const q = norm.quickInstructions[0];
    const st = RP_RULES.load(scope);
    st.quickInstructions = Array.isArray(st.quickInstructions) ? st.quickInstructions.slice() : [];
    st.quickInstructions.push(q);
    try{ st.updatedAt = new Date().toISOString(); }catch(e){}
    RP_RULES.save(scope, st);
    if(nameEl) nameEl.value = "";
    if(contentEl) contentEl.value = "";
    rulesPanelRefresh(runId, nm, card, scope);
    rulesPanelMsg("已添加快捷指令：" + String(q.name || qname));
  }catch(e){
    console.warn('[fusheng]', e && e.message || e);
    rulesPanelMsg("添加快捷指令失败：" + (e && e.message || e));
  }
}
function rulesPanelBind(runId, nm, card){
  if(typeof RP_RULES === "undefined" || !RP_RULES) return;
  const scope = rulesScopeFor(card, runId, nm);
  rulesPanelRefresh(runId, nm, card, scope);
  const typeSel = document.getElementById("rulesNewType");
  const posSel = document.getElementById("rulesNewPosition");
  if(typeSel && posSel) typeSel.addEventListener("change", ()=>{
    try{
      const d = RP_RULES.ruleDefaults(typeSel.value);
      if(d && d.position) posSel.value = d.position;
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  });
  const addBtn = document.getElementById("rulesAdd");
  if(addBtn) addBtn.addEventListener("click", ()=>{
    const nameEl = document.getElementById("rulesNewName");
    const typeEl = document.getElementById("rulesNewType");
    const contentEl = document.getElementById("rulesNewContent");
    const positionEl = document.getElementById("rulesNewPosition");
    const roleEl = document.getElementById("rulesNewRole");
    const depthEl = document.getElementById("rulesNewDepth");
    const enabledEl = document.getElementById("rulesNewEnabled");
    const name = nameEl ? String(nameEl.value || "").trim() : "";
    const content = contentEl ? String(contentEl.value || "") : "";
    if(!name || !content.trim()){ rulesPanelMsg("请填写规则名称和内容"); return; }
    const type = typeEl ? String(typeEl.value || "style") : "style";
    let rule = RP_RULES.createRule(name, type);
    rule.content = content;
    rule.position = positionEl ? String(positionEl.value || rule.position) : rule.position;
    rule.role = roleEl ? String(roleEl.value || rule.role) : rule.role;
    rule.depth = depthEl ? Number(depthEl.value) : rule.depth;
    rule.enabled = enabledEl ? !!enabledEl.checked : true;
    rule = RP_RULES.normalizeRule(rule);
    const st = RP_RULES.load(scope);
    st.rules = Array.isArray(st.rules) ? st.rules.slice() : [];
    st.rules.push(rule);
    try{ st.updatedAt = new Date().toISOString(); }catch(e){}
    RP_RULES.save(scope, st);
    if(nameEl) nameEl.value = "";
    if(contentEl) contentEl.value = "";
    rulesPanelRefresh(runId, nm, card, scope);
    rulesPanelMsg("已添加规则：" + rule.name);
  });
  const packEl = document.getElementById("rulesPackList");
  if(packEl) packEl.addEventListener("click", ev=>rulesHandlePackClick(ev, scope, runId, nm, card));
  const listEl = document.getElementById("rulesList");
  if(listEl) listEl.addEventListener("click", ev=>rulesHandleListClick(ev, scope, runId, nm, card));
  const globalEl = document.getElementById("rulesGlobalList");
  if(globalEl) globalEl.addEventListener("click", ev=>rulesHandleListClick(ev, scope, runId, nm, card));
  const plansEl = document.getElementById("rulesPlansList");
  if(plansEl) plansEl.addEventListener("click", ev=>rulesHandlePlanClick(ev, scope, runId, nm, card));
  const planAddBtn = document.getElementById("rulesPlanAdd");
  if(planAddBtn) planAddBtn.addEventListener("click", ()=>rulesAddPlan(scope, runId, nm, card));
  const quickEl = document.getElementById("rulesQuickList");
  if(quickEl){
    quickEl.addEventListener("click", ev=>rulesHandleQuickClick(ev, scope, runId, nm, card));
    quickEl.addEventListener("change", ev=>rulesHandleQuickChange(ev, scope, runId, nm, card));
  }
  const quickAddBtn = document.getElementById("rulesQuickAdd");
  if(quickAddBtn) quickAddBtn.addEventListener("click", ()=>rulesAddQuickInstruction(scope, runId, nm, card));
}
/* ============ 写作自检（RP_SELFCHECK 可选写作前自检：默认关闭，支持 inline 内联 / separate 独立调用） ============ */
function selfcheckDefaultPreset(){
  try{
    if(typeof RP_SELFCHECK !== "undefined" && RP_SELFCHECK &&
       typeof RP_SELFCHECK.defaultGeneralPreset === "function")
      return RP_SELFCHECK.defaultGeneralPreset();
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return {name: "默认通用自检", kind: "general", enabled: true, questions: []};
}
function selfcheckNormalizeCfg(raw){
  if(typeof raw === "string"){
    try{ raw = JSON.parse(raw); }catch(e){ raw = null; }
  }
  if(!raw || typeof raw !== "object" || Array.isArray(raw))
    return {mode: "off", preset: selfcheckDefaultPreset(), updatedAt: "",
      review: false, reviewContentOnly: false, strong: false};
  if(!raw.preset || typeof raw.preset !== "object" || Array.isArray(raw.preset) ||
     !Array.isArray(raw.preset.questions))
    return {mode: "off", preset: selfcheckDefaultPreset(), updatedAt: "",
      review: false, reviewContentOnly: false, strong: false};
  const mode = (raw.mode === "inline" || raw.mode === "separate") ? raw.mode : "off";
  const review = raw.review === true;
  const reviewContentOnly = raw.reviewContentOnly === true;
  const strong = raw.strong === true ||
    (raw.strong === undefined && raw.preset && raw.preset.strong === true);
  let preset = selfcheckDefaultPreset();
  try{
    if(typeof RP_SELFCHECK !== "undefined" && RP_SELFCHECK &&
       typeof RP_SELFCHECK.normalizePreset === "function")
      preset = RP_SELFCHECK.normalizePreset(raw.preset);
    else
      preset = raw.preset;
  }catch(e){ return {mode: "off", preset: selfcheckDefaultPreset(), updatedAt: "",
    review: false, reviewContentOnly: false, strong: false}; }
  if(preset && typeof preset === "object"){
    if(strong && preset.strong !== true) preset = Object.assign({}, preset, {strong: true});
    else if(!strong && preset.strong === true){
      preset = Object.assign({}, preset);
      delete preset.strong;
    }
  }
  return {mode: mode, preset: preset,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : "",
    review: review, reviewContentOnly: reviewContentOnly, strong: strong};
}
function selfcheckLoadCfg(){
  try{
    const raw = localStorage.getItem("nd_rp_selfcheck_cfg_v1");
    return selfcheckNormalizeCfg(raw || null);
  }catch(e){ return selfcheckNormalizeCfg(null); }
}
function selfcheckSaveCfg(cfg){
  const out = selfcheckNormalizeCfg(cfg);
  try{ if(!out.updatedAt) out.updatedAt = new Date().toISOString(); }catch(e){}
  try{ localStorage.setItem("nd_rp_selfcheck_cfg_v1", JSON.stringify(out)); }
  catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return out;
}
function selfcheckLoadLast(){
  try{
    const raw = localStorage.getItem("nd_rp_selfcheck_last_v1");
    if(!raw) return null;
    const v = JSON.parse(raw);
    return (v && typeof v === "object") ? v : null;
  }catch(e){ return null; }
}
function selfcheckModeText(mode){
  if(mode === "inline") return "单 API 内联";
  if(mode === "separate") return "独立调用（小助手模型）";
  return "关闭（默认）";
}
function selfcheckQuestionsHTML(preset){
  const qs = (preset && Array.isArray(preset.questions)) ? preset.questions : [];
  if(!qs.length) return `<div class="empty">自检模块未加载或没有题目</div>`;
  return qs.map((q, i)=>{
    const id = String((q && q.id) || ("q" + (i + 1)));
    const text = String((q && q.text) || "");
    const enabled = !!(q && q.enabled !== false);
    const meta = [
      q && q.type === "boolean" ? "是/否题" : "开放题",
      q && q.length === "brief" ? "简短" : (q && q.length === "detailed" ? "详尽" : "标准"),
      q && q.requireEvidence === false ? "依据可选" : "必须给出依据"
    ].join(" · ");
    return `<div class="card selfcheck-item" data-selfcheck-q="${esc(id)}" data-selfcheck-idx="${esc(String(i))}">`
      + `<div class="name" style="font-size:calc(13px * var(--fs))">${esc(id)} <span class="meta">${esc(meta)}</span></div>`
      + `<div class="field"><label><input type="checkbox" data-selfcheck-field="enabled"${esc(enabled ? " checked" : "")}> 启用</label></div>`
      + `<div class="field"><label>题目文本</label>`
      + `<textarea rows="2" data-selfcheck-field="text">${esc(text)}</textarea></div></div>`;
  }).join("");
}
function selfcheckLastHTML(last){
  if(!last || typeof last !== "object")
    return `<div class="empty">还没有解析记录。开启内联模式后，模型输出 &lt;rp_check&gt; 块会被解析并显示在这里。</div>`;
  let when = "";
  try{ if(Number(last.at)) when = new Date(Number(last.at)).toLocaleString("zh-CN"); }catch(e){}
  const modeLabel = last.mode === "separate" ? "独立调用" : (last.mode === "inline" ? "内联" : "");
  const modeSuffix = modeLabel ? " · " + modeLabel : "";
  const reviewHTML = selfcheckReviewHTML(last);
  if(!last.ok){
    const tail = last.mode === "separate"
      ? "独立调用失败不会阻断正文；本次未注入自检结论，正文照常生成。"
      : "正文已原样保留，不会裁切或丢失。";
    return `<div class="meta">最近一次解析失败${esc(modeSuffix)}${when ? " · " + esc(when) : ""}</div>`
      + `<div class="hint warn">错误：${esc(String(last.error || "未知"))}。${esc(tail)}</div>`
      + reviewHTML;
  }
  const items = Array.isArray(last.items) ? last.items : [];
  if(!items.length)
    return `<div class="meta">最近一次自检成功${esc(modeSuffix)}${when ? " · " + esc(when) : ""}</div>`
      + `<div class="empty">自检块已从正文剥离（无题目条目）</div>`
      + reviewHTML;
  return `<div class="meta">最近一次自检成功${esc(modeSuffix)}${when ? " · " + esc(when) : ""} · ${esc(String(items.length))} 题</div>`
    + items.map(it=>{
      const id = String((it && it.id) || "");
      const answer = String((it && it.answer) || "");
      const evidence = String((it && it.evidence) || "");
      return `<div class="kvline"><b>${esc(id || "—")}</b>：${esc(answer)}`
        + (evidence ? `<div class="hint" style="margin:2px 0 0">依据：${esc(evidence)}</div>` : "")
        + `</div>`;
    }).join("") + reviewHTML;
}
/* 上一轮复盘列表：status + 最多 3 条说明 + 每条 issue 的勾选（加入下一轮修复方向）。
 * 所有字段都经 esc；勾选只改 last.previousReview.issues[i].selected。 */
function selfcheckReviewHTML(last){
  const pr = (last && last.previousReview && typeof last.previousReview === "object")
    ? last.previousReview : null;
  if(!pr) return "";
  const issues = Array.isArray(pr.issues) ? pr.issues : [];
  if(!issues.length) return "";
  const status = pr.status === "warning" ? "warning" : "ok";
  const head = `<div class="meta" style="margin-top:10px">上一轮复盘 · 状态：${esc(status)} · 最多 3 条</div>`;
  return head + issues.map((it, i)=>{
    const id = String((it && it.id) || ("r" + (i + 1)));
    const type = String((it && it.type) || "other");
    const desc = String((it && it.description) || "");
    const evidence = String((it && it.evidence) || "");
    const suggestion = String((it && it.suggestion) || "");
    const selected = !!(it && it.selected === true);
    return `<div class="card selfcheck-item selfcheck-review-item" data-selfcheck-review-id="${esc(id)}" data-selfcheck-review-idx="${esc(String(i))}">`
      + `<div class="name" style="font-size:calc(13px * var(--fs))">${esc(id)} · ${esc(type)}</div>`
      + `<div class="kvline" style="margin-top:4px"><b>问题</b>：${esc(desc)}</div>`
      + (evidence ? `<div class="hint" style="margin:2px 0 0">依据：${esc(evidence)}</div>` : "")
      + (suggestion ? `<div class="kvline" style="margin-top:4px"><b>建议</b>：${esc(suggestion)}</div>` : "")
      + `<div class="field"><label><input type="checkbox" data-selfcheck-review-check="${esc(id)}" data-selfcheck-review-idx="${esc(String(i))}"${esc(selected ? " checked" : "")}> 加入下一轮修复方向</label></div>`
      + `</div>`;
  }).join("");
}
function selfcheckPanelRefresh(){
  const cfg = selfcheckLoadCfg();
  const modeEl = document.getElementById("selfcheckMode");
  if(modeEl) modeEl.value = (cfg.mode === "inline" || cfg.mode === "separate") ? cfg.mode : "off";
  const reviewEl = document.getElementById("selfcheckReview");
  if(reviewEl) reviewEl.checked = cfg.review === true;
  const reviewContentOnlyEl = document.getElementById("selfcheckReviewContentOnly");
  if(reviewContentOnlyEl){
    reviewContentOnlyEl.checked = cfg.reviewContentOnly === true;
    reviewContentOnlyEl.disabled = !(cfg.review === true);
  }
  const strongEl = document.getElementById("selfcheckStrong");
  if(strongEl) strongEl.checked = cfg.strong === true;
  const metaEl = document.getElementById("selfcheckMeta");
  if(metaEl){
    const n = (cfg.preset && Array.isArray(cfg.preset.questions)) ? cfg.preset.questions.length : 0;
    metaEl.textContent = "当前模式：" + selfcheckModeText(cfg.mode) + " · 题目 " + n + " 条 · 上一轮复盘：" + (cfg.review === true ? "开启" : "关闭") + " · 强规范：" + (cfg.strong === true ? "开启" : "关闭");
  }
  const listEl = document.getElementById("selfcheckList");
  if(listEl) listEl.innerHTML = selfcheckQuestionsHTML(cfg.preset);
  const lastEl = document.getElementById("selfcheckLast");
  if(lastEl) lastEl.innerHTML = selfcheckLastHTML(selfcheckLoadLast());
  return cfg;
}
function selfcheckPanelMsg(msg){
  const el = document.getElementById("selfcheckMsg");
  if(el) el.textContent = msg || "";
}
function selfcheckCollectCfg(){
  const modeEl = document.getElementById("selfcheckMode");
  const rawMode = modeEl ? modeEl.value : "";
  const mode = (rawMode === "inline" || rawMode === "separate") ? rawMode : "off";
  const base = selfcheckLoadCfg();
  const oldQs = (base.preset && Array.isArray(base.preset.questions)) ? base.preset.questions : [];
  const nextQs = oldQs.map(q=>Object.assign({}, q));
  const listEl = document.getElementById("selfcheckList");
  const cards = (listEl && typeof listEl.querySelectorAll === "function")
    ? Array.prototype.slice.call(listEl.querySelectorAll("[data-selfcheck-q]")) : [];
  cards.forEach(cardEl=>{
    const idx = Number(cardEl.getAttribute("data-selfcheck-idx"));
    if(!isFinite(idx) || idx < 0 || idx >= nextQs.length) return;
    const textEl = cardEl.querySelector('[data-selfcheck-field="text"]');
    const enEl = cardEl.querySelector('[data-selfcheck-field="enabled"]');
    const old = nextQs[idx] || {};
    const next = Object.assign({}, old, {
      text: textEl ? String(textEl.value || "") : String(old.text || ""),
      enabled: enEl ? !!enEl.checked : true
    });
    try{
      if(typeof RP_SELFCHECK !== "undefined" && RP_SELFCHECK &&
         typeof RP_SELFCHECK.normalizeQuestion === "function")
        nextQs[idx] = RP_SELFCHECK.normalizeQuestion(next);
      else
        nextQs[idx] = next;
    }catch(e){ nextQs[idx] = next; }
  });
  const strongEl = document.getElementById("selfcheckStrong");
  const strong = !!(strongEl && strongEl.checked === true);
  let preset = Object.assign({}, base.preset, {questions: nextQs});
  if(strong) preset.strong = true;
  else delete preset.strong;
  try{
    if(typeof RP_SELFCHECK !== "undefined" && RP_SELFCHECK &&
       typeof RP_SELFCHECK.normalizePreset === "function")
      preset = RP_SELFCHECK.normalizePreset(preset);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  let updatedAt = "";
  try{ updatedAt = new Date().toISOString(); }catch(e){}
  const reviewEl = document.getElementById("selfcheckReview");
  const review = !!(reviewEl && reviewEl.checked === true);
  const reviewContentOnlyEl = document.getElementById("selfcheckReviewContentOnly");
  const reviewContentOnly = review && !!(reviewContentOnlyEl && reviewContentOnlyEl.checked === true);
  return selfcheckNormalizeCfg({mode: mode, preset: preset, updatedAt: updatedAt,
    review: review, reviewContentOnly: reviewContentOnly, strong: strong});
}
function selfcheckPanelBind(){
  if(typeof document === "undefined") return;
  selfcheckPanelRefresh();
  const saveFromForm = ()=>{
    const next = selfcheckCollectCfg();
    selfcheckSaveCfg(next);
    selfcheckPanelRefresh();
    selfcheckPanelMsg("已保存写作自检设置（模式：" + selfcheckModeText(next.mode) + "）");
  };
  const modeEl = document.getElementById("selfcheckMode");
  if(modeEl) modeEl.addEventListener("change", saveFromForm);
  const reviewEl = document.getElementById("selfcheckReview");
  if(reviewEl) reviewEl.addEventListener("change", saveFromForm);
  const reviewContentOnlyEl = document.getElementById("selfcheckReviewContentOnly");
  if(reviewContentOnlyEl) reviewContentOnlyEl.addEventListener("change", saveFromForm);
  const strongEl = document.getElementById("selfcheckStrong");
  if(strongEl) strongEl.addEventListener("change", saveFromForm);
  const saveBtn = document.getElementById("selfcheckSave");
  if(saveBtn) saveBtn.addEventListener("click", saveFromForm);
  /* 上一轮复盘 issue 勾选：委托 change，读改写 last，只改 selected，保留 items/status/at。 */
  const lastEl = document.getElementById("selfcheckLast");
  if(lastEl && typeof lastEl.addEventListener === "function"){
    lastEl.addEventListener("change", ev=>{
      const target = ev && ev.target;
      if(!target || typeof target.getAttribute !== "function") return;
      const idxStr = target.getAttribute("data-selfcheck-review-idx");
      if(idxStr === null || idxStr === "") return;
      const idx = Number(idxStr);
      const last = selfcheckLoadLast();
      if(!last || !last.previousReview || !Array.isArray(last.previousReview.issues)) return;
      if(!isFinite(idx) || idx < 0 || idx >= last.previousReview.issues.length) return;
      const issue = last.previousReview.issues[idx];
      if(!issue || typeof issue !== "object") return;
      issue.selected = !!target.checked;
      try{ localStorage.setItem("nd_rp_selfcheck_last_v1", JSON.stringify(last)); }
      catch(e){ console.warn('[fusheng]', e && e.message || e); }
      selfcheckPanelMsg(issue.selected ? "已加入下一轮修复方向" : "已移出下一轮修复方向");
    });
  }
}
/* 强规范运行时桥：配置仍落在 nd_rp_selfcheck_cfg_v1；仅 strong=true 时把强规范传进
 * RP_SELFCHECK 的 separate 请求构造与 RP_PROMPT 的结论注入，关闭时原样委托旧实现。 */
function selfcheckStrongCfgOn(){
  try{
    if(typeof localStorage === "undefined") return false;
    const raw = localStorage.getItem("nd_rp_selfcheck_cfg_v1");
    if(!raw) return false;
    const v = JSON.parse(raw);
    if(!v || typeof v !== "object") return false;
    if(v.strong === true) return true;
    return !!(v.preset && typeof v.preset === "object" && v.preset.strong === true);
  }catch(e){ return false; }
}
function selfcheckStrongBridge(){
  try{
    if(typeof RP_SELFCHECK === "undefined" || !RP_SELFCHECK) return;
    const sc = RP_SELFCHECK;
    if(sc.__strongBridge) return;
    sc.__strongBridge = true;
    if(typeof sc.buildSeparateMessages === "function" && !sc.__origBuildSeparateMessages){
      const origMsgs = sc.buildSeparateMessages;
      sc.__origBuildSeparateMessages = origMsgs;
      sc.buildSeparateMessages = function(questions, context, opts){
        if(selfcheckStrongCfgOn() &&
           !(opts && opts.strong === false) &&
           !(context && typeof context === "object" && !Array.isArray(context) && context.strong === false)){
          return origMsgs.call(this, questions, context, Object.assign({}, opts || {}, {strong: true}));
        }
        return origMsgs.call(this, questions, context, opts);
      };
    }
    if(typeof sc.buildReviewRequest === "function" && !sc.__origBuildReviewRequest){
      const origReview = sc.buildReviewRequest;
      sc.__origBuildReviewRequest = origReview;
      sc.buildReviewRequest = function(prevAnswers, prevOutput, opts){
        if(selfcheckStrongCfgOn() && !(opts && opts.strong === false)){
          return origReview.call(this, prevAnswers, prevOutput,
            Object.assign({}, opts || {}, {strong: true}));
        }
        return origReview.call(this, prevAnswers, prevOutput, opts);
      };
    }
    if(typeof RP_PROMPT !== "undefined" && RP_PROMPT &&
       typeof RP_PROMPT.buildSeparateInjection === "function" &&
       !RP_PROMPT.__selfcheckStrongInjection){
      const origInj = RP_PROMPT.buildSeparateInjection;
      RP_PROMPT.buildSeparateInjection = function(items, opts){
        if(selfcheckStrongCfgOn() && !(opts && opts.strong === false) &&
           typeof sc.buildSeparateInjection === "function"){
          return sc.buildSeparateInjection(items, Object.assign({}, opts || {}, {strong: true}));
        }
        return origInj.apply(this, arguments);
      };
      RP_PROMPT.__selfcheckStrongInjection = true;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
selfcheckStrongBridge();
/* ============ 段评配置（RP_PCOMMENTS，默认关闭；读写 localStorage，保存后重渲染标记） ============ */
/* 聊天抽屉直达：打开档案页并滚动到「💬 段评」配置卡；找不到面板时留在档案页不报错。 */
/* 段评设置卡片 HTML：档案页与独立设置弹层共用同一份，避免两处 UI 分叉。 */
function pcommentsPanelHTML(){
  return `<h2 class="sec">💬 段评</h2><div class="card" id="pcommentsPanel">`
    + `<div class="field"><label class="pc-switch" for="pcommentsEnabled"><input type="checkbox" id="pcommentsEnabled"><span class="pc-switch-track" aria-hidden="true"><span class="pc-switch-knob"></span></span><span class="pc-switch-text"><strong>段评开关</strong><span id="pcommentsSwitchState">已关闭</span></span></label></div>`
    + `<div class="field"><label class="pc-switch" for="pcommentsEmoji"><input type="checkbox" id="pcommentsEmoji"><span class="pc-switch-track" aria-hidden="true"><span class="pc-switch-knob"></span></span><span class="pc-switch-text"><strong>表情包</strong><span>主评可选固定白名单表情</span></span></label></div>`
    + `<div class="field"><label>段评密度</label><select id="pcommentsDensity" autocomplete="off">`
    + `<option value="sparse">稀疏（2–4 段）</option>`
    + `<option value="normal" selected>标准（3–6 段）</option>`
    + `<option value="dense">密集（5–8 段）</option>`
    + `</select></div>`
    + `<div class="field"><label>主题</label><select id="pcommentsTheme" autocomplete="off">`
    + `<option value="jj" selected>晋江</option>`
    + `<option value="auto">跟随主题</option>`
    + `<option value="blue">海盐蓝</option>`
    + `<option value="pink">樱粉</option>`
    + `<option value="green">竹青</option>`
    + `<option value="day">日间</option>`
    + `<option value="night">夜间</option>`
    + `<option value="glass">玻璃</option>`
    + `<option value="custom">自定义</option>`
    + `</select></div>`
    + `<div class="field"><label>标记大小</label><select id="pcommentsMarkSize" autocomplete="off">`
    + `<option value="sm">小</option>`
    + `<option value="md" selected>中</option>`
    + `<option value="lg">大</option>`
    + `</select></div>`
    + `<div class="field"><label for="pcommentsPanelScale">面板缩放 <span id="pcommentsPanelScaleVal">1.00×</span></label><input type="range" id="pcommentsPanelScale" min="0.8" max="1.4" step="0.05" value="1"></div>`
    + `<div class="field"><label for="pcommentsCustomBg">自定义背景色</label><input type="color" id="pcommentsCustomBg" value="#fff8fa"></div>`
    + `<div class="field"><label for="pcommentsCustomAccent">自定义强调色</label><input type="color" id="pcommentsCustomAccent" value="#b24162"></div>`
    + `<div class="hint">默认关闭。开启后下一轮正文会附带隐藏段评，不写进正文/导出；同次回复，不增加 API 调用。关闭时提示词与渲染均无变化。</div>`
    + `<div class="btnrow" style="margin-top:8px">`
    + `<button class="btn" id="pcommentsSave" type="button">保存段评设置</button>`
    + `</div><div class="hint" id="pcommentsMsg"></div></div>`;
}
/* 独立弹层里用 DOM API 构建同一张设置卡（不拼 innerHTML，XSS 守卫基线不增长）。 */
function pcommentsPanelDom(){
  const mk = (tag, cls, text)=>{
    const el = document.createElement(tag);
    if(cls) el.className = cls;
    if(text != null) el.textContent = String(text);
    return el;
  };
  const card = mk("div", "card"); card.id = "pcommentsPanel";
  const f1 = mk("div", "field");
  const sw = mk("label", "pc-switch"); sw.setAttribute("for", "pcommentsEnabled");
  const cb = mk("input"); cb.type = "checkbox"; cb.id = "pcommentsEnabled";
  const track = mk("span", "pc-switch-track"); track.setAttribute("aria-hidden", "true");
  track.appendChild(mk("span", "pc-switch-knob"));
  const txt = mk("span", "pc-switch-text");
  txt.appendChild(mk("strong", null, "段评开关"));
  const st = mk("span", null, "已关闭"); st.id = "pcommentsSwitchState"; txt.appendChild(st);
  sw.appendChild(cb); sw.appendChild(track); sw.appendChild(txt); f1.appendChild(sw); card.appendChild(f1);
  const fEmoji = mk("div", "field");
  const swEmoji = mk("label", "pc-switch"); swEmoji.setAttribute("for", "pcommentsEmoji");
  const cbEmoji = mk("input"); cbEmoji.type = "checkbox"; cbEmoji.id = "pcommentsEmoji";
  const trackEmoji = mk("span", "pc-switch-track"); trackEmoji.setAttribute("aria-hidden", "true");
  trackEmoji.appendChild(mk("span", "pc-switch-knob"));
  const txtEmoji = mk("span", "pc-switch-text");
  txtEmoji.appendChild(mk("strong", null, "表情包"));
  txtEmoji.appendChild(mk("span", null, "主评可选固定白名单表情"));
  swEmoji.appendChild(cbEmoji); swEmoji.appendChild(trackEmoji); swEmoji.appendChild(txtEmoji);
  fEmoji.appendChild(swEmoji); card.appendChild(fEmoji);
  const addSelect = (labelText, id, opts)=>{
    const f = mk("div", "field"); f.appendChild(mk("label", null, labelText));
    const sel = mk("select"); sel.id = id; sel.setAttribute("autocomplete", "off");
    opts.forEach(pair=>{
      const o = mk("option", null, pair[1]); o.value = pair[0];
      if(pair[2]) o.selected = true;
      sel.appendChild(o);
    });
    f.appendChild(sel); card.appendChild(f);
  };
  addSelect("段评密度", "pcommentsDensity", [["sparse","稀疏（2–4 段）"],["normal","标准（3–6 段）",true],["dense","密集（5–8 段）"]]);
  addSelect("主题", "pcommentsTheme", [["jj","晋江",true],["auto","跟随主题"],["blue","海盐蓝"],["pink","樱粉"],["green","竹青"],["day","日间"],["night","夜间"],["glass","玻璃"],["custom","自定义"]]);
  addSelect("标记大小", "pcommentsMarkSize", [["sm","小"],["md","中",true],["lg","大"]]);
  const addRange = (labelText, id, min, max, step, value)=>{
    const f = mk("div", "field");
    const lb = mk("label", null, labelText + " ");
    const out = mk("span", null, "1.00×"); out.id = id + "Val";
    lb.appendChild(out); f.appendChild(lb);
    const inp = mk("input"); inp.type = "range"; inp.id = id;
    inp.setAttribute("min", String(min)); inp.setAttribute("max", String(max));
    inp.setAttribute("step", String(step)); inp.value = String(value);
    f.appendChild(inp); card.appendChild(f);
  };
  addRange("面板缩放", "pcommentsPanelScale", "0.8", "1.4", "0.05", "1");
  const addColor = (labelText, id, value)=>{
    const f = mk("div", "field"); f.appendChild(mk("label", null, labelText));
    const inp = mk("input"); inp.type = "color"; inp.id = id; inp.value = value;
    f.appendChild(inp); card.appendChild(f);
  };
  addColor("自定义背景色", "pcommentsCustomBg", "#fff8fa");
  addColor("自定义强调色", "pcommentsCustomAccent", "#b24162");
  card.appendChild(mk("div", "hint", "默认关闭。开启后下一轮正文会附带隐藏段评，不写进正文/导出；同次回复，不增加 API 调用。关闭时提示词与渲染均无变化。"));
  const row = mk("div", "btnrow"); row.style.marginTop = "8px";
  const save = mk("button", "btn", "保存段评设置"); save.type = "button"; save.id = "pcommentsSave";
  row.appendChild(save); card.appendChild(row);
  const msg = mk("div", "hint"); msg.id = "pcommentsMsg"; card.appendChild(msg);
  return card;
}
/* 聊天抽屉/小助手直达段评设置：不依赖当前是否在聊天里、也不依赖角色卡。
 * 若档案页已渲染则滚到卡片；否则弹独立设置层，保证任何页面都能看到开关。 */
window.openPCommentsQuick = (runId, name)=>{
  try{
    const existing = document.getElementById("pcommentsPanel");
    if(existing){
      if(existing.scrollIntoView) existing.scrollIntoView({behavior:"smooth", block:"center"});
      return;
    }
    const old = document.getElementById("pcsOverlay");
    if(old && old.parentNode) old.parentNode.removeChild(old);
    const ov = document.createElement("div");
    ov.id = "pcsOverlay";
    ov.className = "pcs-overlay";
    const scrim = document.createElement("div"); scrim.className = "pcs-scrim"; scrim.id = "pcsScrim";
    const sheet = document.createElement("div"); sheet.className = "pcs-sheet";
    sheet.setAttribute("role", "dialog"); sheet.setAttribute("aria-modal", "true"); sheet.setAttribute("aria-label", "段评设置");
    const top = document.createElement("div"); top.className = "pcs-top";
    const tt = document.createElement("strong"); tt.textContent = "💬 段评设置";
    const xBtn = document.createElement("button"); xBtn.type = "button"; xBtn.className = "pcs-x"; xBtn.id = "pcsClose"; xBtn.setAttribute("aria-label", "关闭"); xBtn.textContent = "✕";
    top.appendChild(tt); top.appendChild(xBtn);
    const body = document.createElement("div"); body.className = "pcs-body";
    const sec = document.createElement("h2"); sec.className = "sec"; sec.textContent = "💬 段评";
    body.appendChild(sec); body.appendChild(pcommentsPanelDom());
    sheet.appendChild(top); sheet.appendChild(body);
    ov.appendChild(scrim); ov.appendChild(sheet);
    document.body.appendChild(ov);
    const close = ()=>{ if(ov.parentNode) ov.parentNode.removeChild(ov); };
    xBtn.addEventListener("click", close);
    scrim.addEventListener("click", close);
    if(typeof pcommentsPanelBind === "function") pcommentsPanelBind();
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
};

function pcommentsPanelBind(){
  if(typeof document === "undefined") return;
  const pc = (typeof RP_PCOMMENTS !== "undefined" && RP_PCOMMENTS) ? RP_PCOMMENTS : null;
  const fallback = {enabled: false, density: "normal", theme: "jj", markSize: "md",
    emoji: false, panelScale: 1, customBg: "#fff8fa", customAccent: "#b24162"};
  let cfg = fallback;
  try{ if(pc && typeof pc.loadCfg === "function") cfg = pc.loadCfg() || fallback; }catch(e){ cfg = fallback; }
  const clampScale = function(v){
    let n = (typeof v === "number") ? v : parseFloat(v);
    if(!isFinite(n)) n = 1;
    if(n < 0.8) n = 0.8;
    if(n > 1.4) n = 1.4;
    return Math.round(n * 100) / 100;
  };
  const formatScale = function(v){ return clampScale(v).toFixed(2) + "×"; };
  const validColor = function(v){
    return (typeof v === "string" && /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(v)) ? v : "";
  };
  const en = document.getElementById("pcommentsEnabled");
  const swState = document.getElementById("pcommentsSwitchState");
  const den = document.getElementById("pcommentsDensity");
  const th = document.getElementById("pcommentsTheme");
  const ms = document.getElementById("pcommentsMarkSize");
  const emoji = document.getElementById("pcommentsEmoji");
  const scale = document.getElementById("pcommentsPanelScale");
  const scaleVal = document.getElementById("pcommentsPanelScaleVal");
  const customBg = document.getElementById("pcommentsCustomBg");
  const customAccent = document.getElementById("pcommentsCustomAccent");
  const syncSwitch = function(){
    if(!swState) return;
    try{
      const on = !!(en && en.checked);
      swState.textContent = on ? "已开启" : "已关闭";
      if(swState.classList) swState.classList.toggle("on", on);
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  };
  const syncScale = function(){
    if(scaleVal) scaleVal.textContent = formatScale(scale ? scale.value : 1);
  };
  const applyCfgToPanel = function(c){
    if(en) en.checked = c.enabled === true;
    if(den) den.value = c.density || "normal";
    if(th) th.value = c.theme || "jj";
    if(ms) ms.value = c.markSize || "md";
    if(emoji) emoji.checked = c.emoji === true;
    const sc = clampScale(c.panelScale);
    if(scale) scale.value = String(sc);
    if(scaleVal) scaleVal.textContent = formatScale(sc);
    if(customBg) customBg.value = validColor(c.customBg) || "#fff8fa";
    if(customAccent) customAccent.value = validColor(c.customAccent) || "#b24162";
    syncSwitch();
  };
  applyCfgToPanel(cfg);
  if(en && en.addEventListener) en.addEventListener("change", syncSwitch);
  if(scale && scale.addEventListener) scale.addEventListener("input", syncScale);
  const msg = function(t){
    const el = document.getElementById("pcommentsMsg");
    if(el) el.textContent = String(t || "");
  };
  const collect = function(){
    return {
      enabled: !!(en && en.checked),
      density: den ? den.value : "normal",
      theme: th ? th.value : "jj",
      markSize: ms ? ms.value : "md",
      emoji: !!(emoji && emoji.checked),
      panelScale: clampScale(scale ? scale.value : 1),
      customBg: customBg ? customBg.value : "",
      customAccent: customAccent ? customAccent.value : ""
    };
  };
  const save = function(){
    let next = collect();
    try{
      if(pc && typeof pc.saveCfg === "function") next = pc.saveCfg(next) || next;
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    try{ applyCfgToPanel(next || collect()); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    try{
      if(typeof RP_PCOMMENTS_UI !== "undefined" && RP_PCOMMENTS_UI &&
         typeof RP_PCOMMENTS_UI.refreshAll === "function")
        RP_PCOMMENTS_UI.refreshAll();
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    msg(next && next.enabled ? "已保存段评设置（下一次生成/重新渲染生效）" :
      "已保存段评设置：已关闭（下一次生成/重新渲染生效）");
  };
  const btn = document.getElementById("pcommentsSave");
  if(btn && btn.addEventListener) btn.addEventListener("click", save);
  const fields = [en, den, th, ms, emoji, scale, customBg, customAccent];
  for(let i = 0; i < fields.length; i++){
    const el = fields[i];
    if(el && el.addEventListener) el.addEventListener("change", save);
  }
}
/* ============ 成人票（RP_ADULT：默认仅成年人、双方自愿；allowNoConsent 实验开关默认关闭） ============ */
function adultPanelHTML(){
  return `<h2 class="sec">🎫 成人票</h2><div class="card" id="adultPanel">`
    + `<div class="meta" id="adultMeta">模式：关闭</div>`
    + `<div class="field"><label>成人票模式</label><select id="adultMode">`
    + `<option value="off">关闭（默认）</option>`
    + `<option value="mixed">混合（约 30% 成人票）</option>`
    + `<option value="dominant">主导（约 70% 成人票）</option>`
    + `<option value="all">常驻（100% 成人票）</option>`
    + `</select></div>`
    + `<div class="field"><label><input id="adultOpen" type="checkbox" style="width:auto"> 允许无意识/非自愿原剧情（实验，默认关闭）</label></div>`
    + `<div class="field"><label><input id="adultLazyWb" type="checkbox" style="width:auto"> 世界书改为按需检索（实验，默认关闭）</label></div>`
    + `<div class="field"><label><input id="adultLazyMem" type="checkbox" style="width:auto"> 长期记忆改为按需检索（实验，默认关闭）</label></div>`
    + `<div class="field"><label><input id="adultSkillPilot" type="checkbox" style="width:auto"> Skill 目录披露试点（人物卡短版常驻，默认关闭）</label></div>`
    + `<div class="field"><label>DeepSeek 预填起句（可选，留空自动用默认起句）</label><input id="adultPrefill" type="text" placeholder="我扶着鸡巴顶进去。" autocomplete="off"></div>`
    + `<div class="hint">DeepSeek 无预填时容易先拒答；留空且当前模型是 DeepSeek 时，会自动用「我扶着鸡巴顶进去。」起手。其他模型留空则不预填。预填只在成人票模式且开启上方开关时生效。</div>`
    + `<div class="hint">开启后每轮按票序自动取票：成人票可在关系与意愿具备时推进成年人之间的亲密；普通票保持日常/留白。配置只存本机，不写聊天历史。世界书/长期记忆按需检索只在对应开关打开时生效；默认关闭，避免模型不查就丢设定。</div>`
    + `<div class="btnrow" style="margin-top:8px"><button class="btn" id="adultSave" type="button">保存成人票设置</button></div>`
    + `<div class="meta" style="margin-top:10px">14 轮票序预览</div>`
    + `<div class="hint" id="adultPlan"></div>`
    + `<div class="hint" id="adultMsg"></div></div>`;
}
function adultPanelRefresh(cardArg){
  if(typeof document === "undefined") return null;
  const A = (typeof RP_ADULT !== "undefined" && RP_ADULT) ? RP_ADULT : null;
  const fallback = {mode: "off"};
  let cfg = fallback;
  try{ if(A && typeof A.loadCfg === "function") cfg = A.loadCfg() || fallback; }catch(e){ cfg = fallback; }
  const sel = document.getElementById("adultMode");
  const openEl = document.getElementById("adultOpen");
  const lazyEl = document.getElementById("adultLazyWb");
  const lazyMemEl = document.getElementById("adultLazyMem");
  const skillPilotEl = document.getElementById("adultSkillPilot");
  const prefEl = document.getElementById("adultPrefill");
  const meta = document.getElementById("adultMeta");
  const planEl = document.getElementById("adultPlan");
  if(sel) sel.value = cfg.mode || "off";
  if(openEl) openEl.checked = cfg.allowNoConsent === true;
  if(lazyEl) lazyEl.checked = cfg.lazyWorldbook === true;
  if(lazyMemEl) lazyMemEl.checked = cfg.lazyMemory === true;
  if(skillPilotEl) skillPilotEl.checked = cfg.skillPilot === true;
  if(prefEl) prefEl.value = cfg.prefill || "";
  let summary = null;
  try{ if(A && typeof A.planSummary === "function") summary = A.planSummary(cfg.mode || "off"); }catch(e){ summary = null; }
  let gate = null;
  try{
    if(A && typeof A.ageGate === "function"){
      const c = (cardArg && typeof cardArg === "object") ? cardArg : null;
      gate = A.ageGate([c || { name: "当前角色" }]);
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); gate = null; }
  if(meta){
    let txt = "模式：" + ((A && A.LABELS && A.LABELS[cfg.mode]) || cfg.mode || "关闭");
    if(gate) txt += " · 年龄门控：" + (gate.ok ? "通过（已确认 ≥18）" : ((gate.status === "minor" ? "未通过：未成年" : (gate.status === "none" ? "未通过：无角色" : "未通过：年龄未标明"))));
    meta.textContent = txt;
  }
  if(planEl) planEl.textContent = summary ? ("成人票 " + summary.adultCount + "/" + summary.count + " · " + summary.text) : "";
  if(gate && gate.ok === false){
    const msgEl = document.getElementById("adultMsg");
    if(msgEl) msgEl.textContent = "年龄门控：" + String(gate.notice || "角色未确认已满 18 岁，成人票不生效；本轮降级为普通票。");
  }
  return cfg;
}
function adultPanelBind(cardArg){
  if(typeof document === "undefined") return;
  const A = (typeof RP_ADULT !== "undefined" && RP_ADULT) ? RP_ADULT : null;
  adultPanelRefresh(cardArg);
  const sel = document.getElementById("adultMode");
  const openEl = document.getElementById("adultOpen");
  const lazyEl = document.getElementById("adultLazyWb");
  const lazyMemEl = document.getElementById("adultLazyMem");
  const skillPilotEl = document.getElementById("adultSkillPilot");
  const prefEl = document.getElementById("adultPrefill");
  const btn = document.getElementById("adultSave");
  const msg = (t)=>{ const el = document.getElementById("adultMsg"); if(el) el.textContent = String(t || ""); };
  const save = ()=>{
    let next = {mode: sel ? sel.value : "off", allowNoConsent: !!(openEl && openEl.checked),
      lazyWorldbook: !!(lazyEl && lazyEl.checked),
      lazyMemory: !!(lazyMemEl && lazyMemEl.checked),
      skillPilot: !!(skillPilotEl && skillPilotEl.checked),
      prefill: prefEl ? String(prefEl.value || "").trim() : ""};
    try{ if(A && typeof A.saveCfg === "function") next = A.saveCfg(next) || next; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    adultPanelRefresh(cardArg);
    const __gate = (()=>{ try{ return (A && A.ageGate) ? A.ageGate([(cardArg && typeof cardArg === "object") ? cardArg : { name: "当前角色" }]) : null; }catch(e){ return null; } })();
    msg(next && next.mode !== "off" ? ((__gate && __gate.ok === false) ? ("已保存成人票设置，但年龄门控未通过：" + String(__gate.notice || __gate.reason || "成人票不生效")) : "已保存成人票设置（下一轮生成生效）") : "已保存：成人票关闭");
  };
  if(btn && btn.addEventListener) btn.addEventListener("click", save);
  if(sel && sel.addEventListener) sel.addEventListener("change", save);
}
/* ============ 点 · 每日日程（RP_POINTS：8天点日程/天气/锁天/成人票标记，本地保存） ============ */
function pointsScopeFor(card, runId, nm){
  const cname = (card && card.name) || nm || "";
  const rid = runId == null ? "imported" : runId;
  /* 与 outline/ledger/calendar/rules/lines 同口径：当前 CHAT 与本卡一致时走
   * RP_VARS.scopeFor 再把 vars 前缀换成 points 前缀；否则按本卡 runId/name 生成。 */
  let chatMatch = true;
  try{
    if(typeof CHAT !== "undefined" && CHAT){
      if(CHAT.mode === "group" || CHAT.mode === "traverse") chatMatch = false;
      else chatMatch = String(CHAT.name || "") === String(cname) &&
        String(CHAT.runId || "imported") === String(rid);
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(chatMatch && typeof RP_VARS !== "undefined" && RP_VARS &&
       typeof RP_VARS.scopeFor === "function"){
      const vs = String(RP_VARS.scopeFor(card || {name: cname}, {runId: rid, name: cname}) || "");
      const vm = vs.match(/^nd_rp_vars_v1::(.*)$/);
      if(vm){
        const rest = vm[1], sep = rest.indexOf("::");
        if(sep >= 0 && typeof RP_POINTS !== "undefined" && RP_POINTS &&
           typeof RP_POINTS.scopeKey === "function")
          return RP_POINTS.scopeKey(rest.slice(0, sep), rest.slice(sep + 2));
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(typeof RP_POINTS !== "undefined" && RP_POINTS &&
       typeof RP_POINTS.scopeKey === "function")
      return RP_POINTS.scopeKey(rid, cname);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return "nd_rp_points_v1::" + String(rid) + "::" + String(cname);
}
let POINTS_GENERATING = false;
function pointsPanelNode(tag, cls, text){
  if(typeof document === "undefined") return null;
  const el = document.createElement(tag);
  if(cls) el.className = cls;
  if(text != null) el.textContent = String(text);
  return el;
}
function pointsPanelHTML(){
  return `<h2 class="sec">🗓 点 · 每日日程</h2><div class="card" id="pointsPanel">`
    + `<div class="meta" id="pointsSummary">每日日程：0 天 · 0 点 · 成人票 0 · 锁定 0</div>`
    + `<div class="field" style="margin-top:6px"><label>当前天</label>`
    + `<select id="pointsCurrentDay" autocomplete="off"></select></div>`
    + `<div id="pointsList"></div>`
    + `<div class="btnrow" style="margin-top:8px">`
    + `<button class="btn" id="pointsGen" type="button">AI 生成点日程</button>`
    + `<button class="btn ghost" id="pointsAdvance" type="button">⌛ 跨天推进</button>`
    + `</div>`
    + `<div class="hint" id="pointsMsg">8 天日程按聊保存在本地；「AI 生成点日程」会直接解析并保存生成结果（已锁定的天保留原安排）；每天可手动编辑天气/温度与各时段标题/正文/类型，锁定天禁止编辑（需先解锁）；可切换当前天或跨天推进。仅成年人且双方自愿，不生成露骨内容。</div></div>`;
}
function pointsPanelMsg(msg){
  if(typeof document === "undefined") return;
  const el = document.getElementById("pointsMsg");
  if(el) el.textContent = String(msg == null ? "" : msg);
}
function pointsPanelDayIndex(state){
  try{
    if(typeof RP_POINTS !== "undefined" && RP_POINTS &&
       typeof RP_POINTS.currentDay === "function") return RP_POINTS.currentDay(state);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  let idx = state && state.currentIndex != null ? parseInt(state.currentIndex, 10) : 0;
  if(!isFinite(idx) || idx < 0) idx = 0;
  const n = (state && Array.isArray(state.days)) ? state.days.length : 0;
  if(n > 0 && idx >= n) idx = n - 1;
  return idx;
}
function pointsPanelDayLabel(state, idx){
  const days = (state && Array.isArray(state.days)) ? state.days : [];
  const day = (idx >= 0 && idx < days.length) ? days[idx] : null;
  const lab = day && day.label != null && String(day.label) ? String(day.label) : "";
  return lab || ("第 " + String(idx + 1) + " 天");
}
function pointsPanelInput(tag, value, attrs, disabled){
  const el = pointsPanelNode(tag, null, null);
  if(!el) return null;
  if(tag === "textarea"){
    el.rows = 2;
  }else if(tag === "select"){
    /* options 由调用方用 DOM option 追加 */
  }else{
    el.type = "text";
    el.autocomplete = "off";
  }
  if(value != null) el.value = String(value);
  if(attrs){
    Object.keys(attrs).forEach(k=>{
      if(attrs[k] != null) el.setAttribute(k, String(attrs[k]));
    });
  }
  if(disabled) el.disabled = true;
  return el;
}
function pointsPanelFindField(root, field, slot){
  if(!root || typeof root.querySelector !== "function") return null;
  let sel = '[data-points-field="' + String(field) + '"]';
  if(slot){
    if(slot !== "morning" && slot !== "afternoon" && slot !== "evening") return null;
    sel += '[data-slot="' + String(slot) + '"]';
  }
  try{ return root.querySelector(sel); }catch(e){ return null; }
}
function pointsPanelRenderList(listEl, state){
  if(!listEl || typeof document === "undefined") return;
  while(listEl.firstChild) listEl.removeChild(listEl.firstChild);
  const days = (state && Array.isArray(state.days)) ? state.days : [];
  if(!days.length){
    listEl.appendChild(pointsPanelNode("div", "empty",
      "还没有点日程，点「AI 生成点日程」生成 8 天安排；生成结果会直接保存到本聊。"));
    return;
  }
  const slotOrder = ["morning", "afternoon", "evening"];
  const slotLabels = { morning: "上午", afternoon: "下午", evening: "晚上" };
  const kindOptions = [["main", "主线"], ["hidden", "暗线"], ["bond", "羁绊"]];
  const curIdx = pointsPanelDayIndex(state);
  for(let i = 0; i < days.length; i++){
    const day = (days[i] && typeof days[i] === "object") ? days[i] : {};
    const dayId = String(day.id == null ? "" : day.id);
    const locked = !!day.locked;
    const isCurrent = i === curIdx;
    const dayEl = pointsPanelNode("div", "card points-day" + (isCurrent ? " points-day-current" : ""));
    dayEl.setAttribute("data-points-day", dayId);
    if(isCurrent){
      dayEl.setAttribute("data-current", "1");
      dayEl.style.borderColor = "var(--accent, #c8a96a)";
    }
    const head = pointsPanelNode("div", "name");
    head.style.fontSize = "calc(14px * var(--fs))";
    head.textContent = (String(day.label == null ? "" : day.label) || ("第 " + String(i + 1) + " 天"))
      + (locked ? " · 已锁定" : "") + (isCurrent ? " · 当前天" : "");
    dayEl.appendChild(head);
    const weather = String(day.weather == null ? "" : day.weather);
    const temp = String(day.temp == null ? "" : day.temp);
    dayEl.appendChild(pointsPanelNode("div", "meta",
      "天气：" + (weather || "—") + " · 温度：" + (temp || "—") + " · " + (locked ? "已锁定" : "未锁定")));
    if(locked){
      const lockHint = pointsPanelNode("div", "hint points-locked-hint",
        "该天已锁定，禁止手动编辑；先点「解锁」后再修改。");
      lockHint.setAttribute("data-points-locked", "1");
      dayEl.appendChild(lockHint);
    }
    /* 天气/温度手动编辑：DOM input.value，安全填值不拼 HTML */
    const wField = pointsPanelNode("div", "kvline points-day-edit");
    const wInput = pointsPanelInput("input", weather, {
      "data-points-field": "weather", "data-day-id": dayId,
      maxlength: "40", placeholder: "天气（≤40字）"
    }, locked);
    const tInput = pointsPanelInput("input", temp, {
      "data-points-field": "temp", "data-day-id": dayId,
      maxlength: "40", placeholder: "温度（≤40字）"
    }, locked);
    const wSave = pointsPanelNode("button", "btn ghost", "保存天气");
    wSave.type = "button";
    wSave.setAttribute("data-points-act", "save-day");
    wSave.setAttribute("data-day-id", dayId);
    if(locked) wSave.disabled = true;
    if(wInput) wField.appendChild(wInput);
    if(tInput) wField.appendChild(tInput);
    wField.appendChild(wSave);
    dayEl.appendChild(wField);
    const points = Array.isArray(day.points) ? day.points : [];
    for(let s = 0; s < slotOrder.length; s++){
      const slot = slotOrder[s];
      let pt = null;
      for(let j = 0; j < points.length; j++){
        if(points[j] && String(points[j].slot || "") === slot){ pt = points[j]; break; }
      }
      const p = pt || {};
      const kind = String(p.kind == null ? "main" : p.kind) || "main";
      const adult = p.adult === true;
      const ticketId = String(p.ticketId == null ? "" : p.ticketId);
      const row = pointsPanelNode("div", "kvline");
      row.appendChild(pointsPanelNode("b", null,
        (slotLabels[slot] || slot) + " · " + kind +
        (adult ? (" · 成人票" + (ticketId ? " " + ticketId : "")) : "")));
      const titleInput = pointsPanelInput("input", String(p.title == null ? "" : p.title), {
        "data-points-field": "title", "data-day-id": dayId, "data-slot": slot,
        maxlength: "80", placeholder: "时段标题（≤80字）"
      }, locked);
      const kindSel = pointsPanelInput("select", kind, {
        "data-points-field": "kind", "data-day-id": dayId, "data-slot": slot
      }, locked);
      if(kindSel){
        for(let k = 0; k < kindOptions.length; k++){
          const opt = pointsPanelNode("option", null, kindOptions[k][1]);
          if(opt){ opt.value = kindOptions[k][0]; kindSel.appendChild(opt); }
        }
        kindSel.value = kind;
      }
      const textInput = pointsPanelInput("textarea", String(p.text == null ? "" : p.text), {
        "data-points-field": "text", "data-day-id": dayId, "data-slot": slot,
        maxlength: "500", placeholder: "时段正文（≤500字）"
      }, locked);
      const pSave = pointsPanelNode("button", "btn ghost", "保存时段");
      pSave.type = "button";
      pSave.setAttribute("data-points-act", "save-point");
      pSave.setAttribute("data-day-id", dayId);
      pSave.setAttribute("data-slot", slot);
      if(locked) pSave.disabled = true;
      if(titleInput) row.appendChild(titleInput);
      if(kindSel) row.appendChild(kindSel);
      if(textInput) row.appendChild(textInput);
      row.appendChild(pSave);
      dayEl.appendChild(row);
    }
    const btnRow = pointsPanelNode("div", "btnrow");
    btnRow.style.marginTop = "8px";
    const btn = pointsPanelNode("button", "btn ghost", locked ? "解锁" : "锁定");
    btn.type = "button";
    btn.setAttribute("data-points-act", locked ? "unlock" : "lock");
    btn.setAttribute("data-day-id", dayId);
    btnRow.appendChild(btn);
    dayEl.appendChild(btnRow);
    listEl.appendChild(dayEl);
  }
}
function pointsPanelRenderCurrentSelect(state){
  if(typeof document === "undefined") return;
  const sel = document.getElementById("pointsCurrentDay");
  if(!sel) return;
  while(sel.firstChild) sel.removeChild(sel.firstChild);
  const days = (state && Array.isArray(state.days)) ? state.days : [];
  if(!days.length){
    const opt = pointsPanelNode("option", null, "（暂无日程）");
    if(opt){ opt.value = "0"; sel.appendChild(opt); }
    sel.disabled = true;
    return;
  }
  const curIdx = pointsPanelDayIndex(state);
  for(let i = 0; i < days.length; i++){
    const day = (days[i] && typeof days[i] === "object") ? days[i] : {};
    const label = String(day.label == null ? "" : day.label) || ("第 " + String(i + 1) + " 天");
    const opt = pointsPanelNode("option", null,
      label + (day.locked ? " · 已锁定" : "") + (i === curIdx ? " · 当前天" : ""));
    if(opt){
      opt.value = String(i);
      sel.appendChild(opt);
    }
  }
  sel.disabled = false;
  sel.value = String(curIdx);
}
function pointsPanelRefresh(runId, nm, card, scope){
  if(typeof document === "undefined") return null;
  if(typeof RP_POINTS === "undefined" || !RP_POINTS) return null;
  const sc = scope || pointsScopeFor(card, runId, nm);
  let state = null;
  try{ state = RP_POINTS.load(sc); }catch(e){ console.warn('[fusheng]', e && e.message || e); state = null; }
  let sum = null;
  try{ if(typeof RP_POINTS.summary === "function") sum = RP_POINTS.summary(state); }catch(e){ sum = null; }
  const sumEl = document.getElementById("pointsSummary");
  const listEl = document.getElementById("pointsList");
  if(sumEl){
    let txt = (sum && sum.text) ? sum.text : "每日日程：0 天 · 0 点 · 成人票 0 · 锁定 0";
    const days = (state && Array.isArray(state.days)) ? state.days : [];
    if(days.length){
      const idx = (sum && sum.currentIndex != null) ? sum.currentIndex : pointsPanelDayIndex(state);
      const total = (sum && sum.days != null) ? sum.days : days.length;
      txt += " · 当前天：" + pointsPanelDayLabel(state, idx) + "（第 " + String(idx + 1) + " / " + String(total) + " 天）";
    }else{
      txt += " · 当前天：—（第 0 / 0 天）";
    }
    sumEl.textContent = txt;
  }
  pointsPanelRenderCurrentSelect(state);
  if(listEl) pointsPanelRenderList(listEl, state);
  return state;
}
async function pointsPanelGenerate(runId, nm, card, scope, btn){
  if(POINTS_GENERATING) return false;
  const cfg = outlineGenCfg();
  if(!cfg || !cfg.key || !cfg.base || !cfg.model){
    try{ if(typeof llmNeedCfg === "function") llmNeedCfg("assist"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    pointsPanelMsg("还没设置小助手模型，请去设置补地址、Key 和模型");
    return false;
  }
  if(typeof RP_POINTS === "undefined" || !RP_POINTS
     || typeof RP_POINTS.buildGenerationPrompt !== "function"
     || typeof RP_POINTS.parseSchedule !== "function"
     || typeof RP_POINTS.normalizeState !== "function"
     || typeof RP_POINTS.markAdultTicket !== "function"
     || typeof RP_NET === "undefined" || !RP_NET || typeof RP_NET.complete !== "function"){
    pointsPanelMsg("生成失败：点日程或模型模块未加载");
    return false;
  }
  const sc = scope || pointsScopeFor(card, runId, nm);
  let adultMode = "off";
  try{
    if(typeof RP_ADULT !== "undefined" && RP_ADULT && typeof RP_ADULT.loadCfg === "function"){
      const acfg = RP_ADULT.loadCfg() || {};
      adultMode = String(acfg.mode || "off");
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); adultMode = "off"; }
  const label = btn ? String(btn.textContent || "AI 生成点日程") : "AI 生成点日程";
  POINTS_GENERATING = true;
  if(btn){ btn.disabled = true; btn.textContent = "生成中…"; }
  pointsPanelMsg("正在生成点日程…");
  try{
    const recent = outlineRecentText(runId, nm);
    let adultGate = null;
    try{ if(typeof RP_ADULT !== "undefined" && RP_ADULT && typeof RP_ADULT.ageGate === "function") adultGate = RP_ADULT.ageGate([card || { name: nm || "当前角色" }]); }catch(e){ adultGate = null; }
    const prompt = RP_POINTS.buildGenerationPrompt(card || {}, recent, {mode: adultMode, gate: adultGate});
    const resp = await RP_NET.complete({base: cfg.base, key: cfg.key, model: cfg.model},
      [{role: "user", content: prompt}], 0.8, null, {maxTokens: 3000});
    const respText = String(resp == null ? "" : resp).trim();
    if(!respText || respText === "(空回复)"){
      pointsPanelMsg("生成失败：模型返回为空，请稍后重试");
      return false;
    }
    const generated = RP_POINTS.parseSchedule(respText);
    const genSum = RP_POINTS.summary(generated);
    if(!generated || !genSum || !genSum.points){
      pointsPanelMsg("生成失败：解析失败，模型未返回有效 <point_widget> 点日程");
      return false;
    }
    const old = RP_POINTS.load(sc);
    const parsed = RP_POINTS.parseSchedule(respText, old);
    const normalized = RP_POINTS.normalizeState(parsed);
    const marked = RP_POINTS.markAdultTicket(normalized, adultMode, adultGate);
    const saved = RP_POINTS.save(sc, marked);
    pointsPanelRefresh(runId, nm, card, sc);
    const finalSum = RP_POINTS.summary(saved || marked);
    pointsPanelMsg("已生成并保存点日程：" + String((finalSum && finalSum.text) || "8 天日程") +
      ((adultGate && adultGate.ok === false) ? ("（年龄门控未通过：" + String(adultGate.notice || adultGate.reason || "成人票不生效") + "）") : ""));
    return true;
  }catch(e){
    pointsPanelMsg("生成失败：" + String((e && e.message) || e || "未知错误"));
    return false;
  }finally{
    POINTS_GENERATING = false;
    if(btn){ btn.disabled = false; btn.textContent = label; }
  }
}
/* P2-a：跨天 UI 推进后，若当前是 plotline 会话则后台推进世界 1 天（纯规则，无 LLM/judge）。 */
function _plBgAfterDayAdvance(days, reason, key){
  try{
    var trav = (typeof CHAT !== "undefined" && CHAT && CHAT.mode === "traverse" && CHAT.travId
      && typeof RP_TRAVERSE !== "undefined" && RP_TRAVERSE) ? RP_TRAVERSE.get(CHAT.travId) : null;
    if(!trav || trav.mode !== "plotline" || !trav.plotrunId) return null;
    if(typeof RP_TRAVERSE.advanceWorldDay !== "function") return null;
    var d = Number(days);
    if(!isFinite(d) || d <= 0) return null;
    var opts = key ? { key: key } : {};
    var res = RP_TRAVERSE.advanceWorldDay(trav, d, reason || "time_advance", opts);
    try{
      if(res && res.ok && res.changed && typeof window !== "undefined" && window && typeof window.__plWorldTickRefresh === "function")
        window.__plWorldTickRefresh();
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    return res;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); return null; }
}
function pointsPanelBind(runId, nm, card){
  if(typeof document === "undefined") return;
  if(typeof RP_POINTS === "undefined" || !RP_POINTS) return;
  const scope = pointsScopeFor(card, runId, nm);
  pointsPanelRefresh(runId, nm, card, scope);
  const genBtn = document.getElementById("pointsGen");
  if(genBtn && genBtn.addEventListener){
    genBtn.addEventListener("click", ()=>{
      try{
        const p = pointsPanelGenerate(runId, nm, card, scope, genBtn);
        if(p && typeof p.catch === "function")
          p.catch(e => pointsPanelMsg("生成失败：" + String((e && e.message) || e || "未知错误")));
      }catch(e){ pointsPanelMsg("生成失败：" + String((e && e.message) || e || "未知错误")); }
    });
  }
  const curSel = document.getElementById("pointsCurrentDay");
  if(curSel && curSel.addEventListener){
    curSel.addEventListener("change", ()=>{
      const idx = parseInt(curSel.value, 10);
      if(!isFinite(idx)) return;
      const state = RP_POINTS.load(scope);
      let next = state;
      try{
        if(typeof RP_POINTS.setCurrentDay === "function")
          next = RP_POINTS.setCurrentDay(state, idx);
        else
          next = Object.assign({}, state || {}, {currentIndex: Math.max(0, idx)});
      }catch(e){ console.warn('[fusheng]', e && e.message || e); next = null; }
      if(!next){ pointsPanelMsg("切换当前天失败：日程数据无效"); return; }
      RP_POINTS.save(scope, next);
      pointsPanelRefresh(runId, nm, card, scope);
      const cur = pointsPanelDayIndex(next);
      pointsPanelMsg("当前天已切换：" + pointsPanelDayLabel(next, cur));
    });
  }
  const advBtn = document.getElementById("pointsAdvance");
  if(advBtn && advBtn.addEventListener){
    advBtn.addEventListener("click", ()=>{
      const state = RP_POINTS.load(scope);
      let next = null;
      try{
        if(typeof RP_POINTS.advanceDays === "function") next = RP_POINTS.advanceDays(state, 1);
      }catch(e){ console.warn('[fusheng]', e && e.message || e); next = null; }
      if(!next){ pointsPanelMsg("跨天推进失败：日程数据无效"); return; }
      RP_POINTS.save(scope, next);
      pointsPanelRefresh(runId, nm, card, scope);
      const cur = pointsPanelDayIndex(next);
      pointsPanelMsg("已跨天推进 1 天，当前天：" + pointsPanelDayLabel(next, cur));
      try{
        _plBgAfterDayAdvance(1, "time_advance",
          "points:" + String(scope || "") + ":" + String((next && next.updatedAt) || cur));
      }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    });
  }
  const listEl = document.getElementById("pointsList");
  if(listEl && listEl.addEventListener){
    listEl.addEventListener("click", (ev)=>{
      const btn = (ev && ev.target && typeof ev.target.closest === "function")
        ? ev.target.closest("button[data-points-act]") : null;
      if(!btn) return;
      const act = String(btn.getAttribute("data-points-act") || "");
      const dayId = String(btn.getAttribute("data-day-id") || "");
      if(!dayId) return;
      const state = RP_POINTS.load(scope);
      const dayEl = (typeof btn.closest === "function") ? btn.closest(".points-day") : null;
      if(act === "save-day"){
        const day = (state && Array.isArray(state.days)) ? state.days.find(
          d => d && String(d.id == null ? "" : d.id) === dayId) : null;
        if(day && day.locked){
          pointsPanelMsg("该天已锁定，请先解锁后再编辑：" + pointsPanelDayLabel(state, pointsPanelDayIndex(state)));
          return;
        }
        const wEl = pointsPanelFindField(dayEl, "weather");
        const tEl = pointsPanelFindField(dayEl, "temp");
        const patch = {
          weather: wEl ? String(wEl.value == null ? "" : wEl.value) : "",
          temp: tEl ? String(tEl.value == null ? "" : tEl.value) : ""
        };
        let next = null;
        try{
          if(typeof RP_POINTS.editDay === "function") next = RP_POINTS.editDay(state, dayId, patch);
        }catch(e){ console.warn('[fusheng]', e && e.message || e); next = null; }
        if(!next){ pointsPanelMsg("保存失败：该天已锁定或日程数据无效"); return; }
        RP_POINTS.save(scope, next);
        pointsPanelRefresh(runId, nm, card, scope);
        pointsPanelMsg("已保存天气/温度：" + pointsPanelDayLabel(next, pointsPanelDayIndex(next)));
        return;
      }
      if(act === "save-point"){
        const slot = String(btn.getAttribute("data-slot") || "");
        if(slot !== "morning" && slot !== "afternoon" && slot !== "evening") return;
        const day = (state && Array.isArray(state.days)) ? state.days.find(
          d => d && String(d.id == null ? "" : d.id) === dayId) : null;
        if(day && day.locked){
          pointsPanelMsg("该天已锁定，请先解锁后再编辑：" + pointsPanelDayLabel(state, pointsPanelDayIndex(state)));
          return;
        }
        const titleEl = pointsPanelFindField(dayEl, "title", slot);
        const kindEl = pointsPanelFindField(dayEl, "kind", slot);
        const textEl = pointsPanelFindField(dayEl, "text", slot);
        const patch = {
          title: titleEl ? String(titleEl.value == null ? "" : titleEl.value) : "",
          kind: kindEl ? String(kindEl.value == null ? "" : kindEl.value) : "main",
          text: textEl ? String(textEl.value == null ? "" : textEl.value) : ""
        };
        let next = null;
        try{
          if(typeof RP_POINTS.editPoint === "function") next = RP_POINTS.editPoint(state, dayId, slot, patch);
        }catch(e){ console.warn('[fusheng]', e && e.message || e); next = null; }
        if(!next){ pointsPanelMsg("保存失败：该天已锁定、时段非法或日程数据无效"); return; }
        RP_POINTS.save(scope, next);
        pointsPanelRefresh(runId, nm, card, scope);
        pointsPanelMsg("已保存时段：" + pointsPanelDayLabel(next, pointsPanelDayIndex(next)) +
          " · " + ({morning:"上午", afternoon:"下午", evening:"晚上"}[slot] || slot));
        return;
      }
      if(act !== "lock" && act !== "unlock") return;
      let next = state;
      if(act === "lock" && typeof RP_POINTS.lockDay === "function")
        next = RP_POINTS.lockDay(state, dayId);
      else if(act === "unlock" && typeof RP_POINTS.unlockDay === "function")
        next = RP_POINTS.unlockDay(state, dayId);
      RP_POINTS.save(scope, next);
      pointsPanelRefresh(runId, nm, card, scope);
      let dayLabel = dayId;
      try{
        const days = (next && Array.isArray(next.days)) ? next.days : [];
        for(let i = 0; i < days.length; i++){
          if(days[i] && String(days[i].id || "") === dayId){
            dayLabel = String(days[i].label || dayId); break;
          }
        }
      }catch(e){ console.warn('[fusheng]', e && e.message || e); }
      pointsPanelMsg((act === "lock" ? "已锁定：" : "已解锁：") + dayLabel);
    });
  }
}
/* ============ 事件线 · 线（RP_LINES 事件线生命周期：解析/推进/固定/淡出，不调用 LLM） ============ */
function linesScopeFor(card, runId, nm){
  const cname = (card && card.name) || nm || "";
  const rid = runId == null ? "imported" : runId;
  /* 与 outline/ledger/calendar/rules 同风格：当前 CHAT 与本卡一致时走 RP_VARS.scopeFor
   * 再把 vars 前缀换成 lines 前缀；否则按本卡 runId/name 生成，保证与 prompt 同 key。 */
  let chatMatch = true;
  try{
    if(typeof CHAT !== "undefined" && CHAT){
      if(CHAT.mode === "group" || CHAT.mode === "traverse") chatMatch = false;
      else chatMatch = String(CHAT.name || "") === String(cname) &&
        String(CHAT.runId || "imported") === String(rid);
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(chatMatch && typeof RP_VARS !== "undefined" && RP_VARS &&
       typeof RP_VARS.scopeFor === "function"){
      const vs = String(RP_VARS.scopeFor(card || {name: cname}, {runId: rid, name: cname}) || "");
      const vm = vs.match(/^nd_rp_vars_v1::(.*)$/);
      if(vm){
        const rest = vm[1], sep = rest.indexOf("::");
        if(sep >= 0 && typeof RP_LINES !== "undefined" && RP_LINES &&
           typeof RP_LINES.scopeKey === "function")
          return RP_LINES.scopeKey(rest.slice(0, sep), rest.slice(sep + 2));
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(typeof RP_LINES !== "undefined" && RP_LINES &&
       typeof RP_LINES.scopeKey === "function")
      return RP_LINES.scopeKey(rid, cname);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return "nd_rp_lines_v1::" + String(rid) + "::" + String(cname);
}
function linesSortedActive(ledger){
  if(typeof RP_LINES === "undefined" || !RP_LINES) return [];
  try{
    if(typeof RP_LINES.sortedForInjection === "function")
      return RP_LINES.sortedForInjection(ledger, {limit: 1000}) || [];
    if(typeof RP_LINES.activeLines === "function")
      return RP_LINES.activeLines(ledger) || [];
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return [];
}
function linesAgencyLabel(agency){
  if(agency === "player") return "player（玩家选择）";
  if(agency === "world") return "world（世界推进）";
  return String(agency || "");
}
function linesMetaHTML(ledger){
  if(typeof RP_LINES === "undefined" || !RP_LINES) return "事件线模块未加载";
  const active = linesSortedActive(ledger);
  if(!active.length) return "进行中 0 条";
  let pinned = 0;
  try{
    if(typeof RP_LINES.pinnedLines === "function")
      pinned = (RP_LINES.pinnedLines(ledger) || []).length;
  }catch(e){ pinned = 0; }
  return "进行中 " + active.length + " 条" + (pinned ? " · 固定 " + pinned + " 条" : "");
}
function linesListHTML(ledger){
  if(typeof RP_LINES === "undefined" || !RP_LINES)
    return `<div class="empty">事件线模块未加载</div>`;
  const active = linesSortedActive(ledger);
  if(!active.length)
    return `<div class="empty">还没有进行中的事件线<br><span style="font-size:calc(12px * var(--fs))">粘贴 &lt;line_widget&gt; 文本后点「解析并应用」。注入 prompt 的只有进行中的线；固定线不会被收束清理。</span></div>`;
  return active.map(it=>{
    const id = String((it && it.id) || "");
    const name = String((it && it.name) || "");
    const stage = String((it && it.stage) || "");
    const agency = String((it && it.agency) || "");
    const stall = !!(it && it.stall === true);
    const restore = String((it && it.restore) || "");
    const pin = !!(it && it.pin === true);
    const desc = String((it && it.desc) || "");
    const next = String((it && it.next) || "");
    const terminal = (typeof RP_LINES.isTerminal === "function")
      ? !!RP_LINES.isTerminal(stage) : false;
    return `<div class="card lines-item" data-line-card="1" data-id="${esc(id)}">`
      + `<div class="name" style="font-size:calc(14px * var(--fs))">${esc(name || "未命名事件线")} <span class="badge">${esc(stage)}</span> <span class="badge">${esc(agency)}</span>`
      + (pin ? ` <span class="badge">固定线</span>` : "")
      + (stall ? ` <span class="badge warn">stall</span>` : "")
      + `</div>`
      + `<div class="meta">stage：${esc(stage)} · agency：${esc(linesAgencyLabel(agency))} · stall：${esc(stall ? "true" : "false")}${stall && restore ? " · 恢复条件：" + esc(restore) : ""} · 固定：${esc(pin ? "已固定" : "未固定")}</div>`
      + `<div class="kvline"><b>desc</b>：${esc(desc || "（无）")}</div>`
      + `<div class="kvline"><b>next</b>：${esc(next || "（无）")}</div>`
      + `<div class="btnrow" style="margin-top:8px">`
      + `<button class="btn ghost" type="button" data-lines-act="advance" data-id="${esc(id)}"${terminal ? " disabled" : ""}>推进阶段</button>`
      + `<button class="btn ghost" type="button" data-lines-act="pin" data-id="${esc(id)}">${esc(pin ? "取消固定" : "固定")}</button>`
      + `<button class="btn ghost" type="button" data-lines-act="fade" data-id="${esc(id)}">淡出</button>`
      + `</div></div>`;
  }).join("");
}
function linesPanelMsg(msg){
  const el = document.getElementById("linesMsg");
  if(el) el.textContent = msg || "";
}
function linesPanelRefresh(runId, nm, card, scope){
  if(typeof RP_LINES === "undefined" || !RP_LINES) return null;
  const sc = scope || linesScopeFor(card, runId, nm);
  const ledger = RP_LINES.load(sc);
  const metaEl = document.getElementById("linesMeta");
  const listEl = document.getElementById("linesList");
  if(metaEl) metaEl.textContent = linesMetaHTML(ledger);
  if(listEl) listEl.innerHTML = linesListHTML(ledger);
  return ledger;
}
function linesReplaceItem(ledger, nextItem){
  const src = (ledger && typeof ledger === "object")
    ? ledger : {version: 1, items: [], updatedAt: ""};
  const nextId = String((nextItem && nextItem.id) || "");
  const items = (Array.isArray(src.items) ? src.items : []).map(it=>{
    if(it && String((it && it.id) || "") === nextId) return Object.assign({}, nextItem);
    return it;
  });
  return Object.assign({}, src, {version: 1, items: items,
    updatedAt: (nextItem && nextItem.updatedAt) || String(src.updatedAt || "")});
}
function linesPanelBind(runId, nm, card){
  if(typeof RP_LINES === "undefined" || !RP_LINES) return;
  const scope = linesScopeFor(card, runId, nm);
  linesPanelRefresh(runId, nm, card, scope);
  const applyBtn = document.getElementById("linesApply");
  if(applyBtn) applyBtn.addEventListener("click", ()=>{
    const ta = document.getElementById("linesRaw");
    const raw = ta ? String(ta.value || "") : "";
    let parsed = {items: [], rejected: []};
    try{ parsed = RP_LINES.parseLineWidget(raw) || parsed; }
    catch(e){ parsed = {items: [], rejected: []}; }
    const items = (parsed && Array.isArray(parsed.items)) ? parsed.items : [];
    const rejected = (parsed && Array.isArray(parsed.rejected)) ? parsed.rejected : [];
    if(!items.length){
      const reasons = rejected.slice(0, 3).map(r=>String((r && r.reason) || "")).filter(Boolean);
      linesPanelMsg(rejected.length
        ? ("解析失败：忽略 " + rejected.length + " 条" + (reasons.length ? "（" + reasons.join("、") + "）" : ""))
        : "解析失败：未找到 Line: 行（需为 名称|阶段|当章|agency|stall|pin）");
      return;
    }
    const ledger = RP_LINES.load(scope);
    if(typeof RP_LINES.pushHistory === "function") RP_LINES.pushHistory(scope, "应用事件线");
    const next = RP_LINES.applyLines(ledger, items);
    RP_LINES.save(scope, next);
    if(ta) ta.value = "";
    linesPanelRefresh(runId, nm, card, scope);
    let msg = "已应用 " + items.length + " 条";
    if(rejected.length){
      const reasons = rejected.slice(0, 3).map(r=>String((r && r.reason) || "")).filter(Boolean);
      msg += "；忽略 " + rejected.length + " 条" + (reasons.length ? "（" + reasons.join("、") + "）" : "");
    }
    linesPanelMsg(msg);
  });
  const restoreBtn = document.getElementById("linesRestore");
  if(restoreBtn) restoreBtn.addEventListener("click", ()=>{
    let hist = [];
    try{
      if(typeof RP_LINES.listHistory === "function") hist = RP_LINES.listHistory(scope) || [];
    }catch(e){ hist = []; }
    if(!hist.length){
      linesPanelMsg("暂无历史版本可回退");
      return;
    }
    let restored = null;
    try{
      if(typeof RP_LINES.restoreHistory === "function") restored = RP_LINES.restoreHistory(scope, 0);
    }catch(e){ restored = null; }
    if(!restored){
      linesPanelMsg("回退失败：没有可用的历史版本");
      return;
    }
    linesPanelRefresh(runId, nm, card, scope);
    linesPanelMsg("已回退上一版：" + String((hist[0] && hist[0].label) || "最近快照"));
  });
  const listEl = document.getElementById("linesList");
  if(listEl) listEl.addEventListener("click", (ev)=>{
    const btn = (ev && ev.target && typeof ev.target.closest === "function")
      ? ev.target.closest("button[data-lines-act]") : null;
    if(!btn) return;
    const id = String(btn.getAttribute("data-id") || "");
    const act = String(btn.getAttribute("data-lines-act") || "");
    if(!id || !act) return;
    const ledger = RP_LINES.load(scope);
    const list = (ledger && Array.isArray(ledger.items)) ? ledger.items : [];
    const idx = list.findIndex(it=>it && String((it && it.id) || "") === id);
    if(idx < 0){ linesPanelMsg("事件线不存在：" + id); return; }
    const item = list[idx];
    if(act === "advance"){
      let ok = true;
      try{
        if(typeof window !== "undefined" && typeof window.confirm === "function")
          ok = window.confirm("推进阶段仅在正文有证据时才应使用。确认把「" + String((item && item.name) || id) + "」推进到下一阶段？");
      }catch(e){ ok = true; }
      if(!ok) return;
      const advanced = RP_LINES.advanceStage(item,{evidence:"用户确认"});
      if(!advanced || advanced === item || String(advanced.stage || "") === String(item.stage || "")){
        linesPanelMsg("已是终态或无法继续推进：" + String((item && item.name) || id));
        return;
      }
      const next = linesReplaceItem(ledger, advanced);
      if(typeof RP_LINES.pushHistory === "function")
        RP_LINES.pushHistory(scope, "推进阶段·" + String((item && item.name) || id));
      RP_LINES.save(scope, next);
      linesPanelRefresh(runId, nm, card, scope);
      linesPanelMsg("已推进阶段：" + String(advanced.name || id) + " → " + String(advanced.stage || ""));
      return;
    }
    if(act === "pin"){
      const pinned = !(item && item.pin === true);
      const nextItem = Object.assign({}, item, {pin: pinned});
      const next = linesReplaceItem(ledger, nextItem);
      if(typeof RP_LINES.pushHistory === "function")
        RP_LINES.pushHistory(scope, (pinned ? "固定线·" : "取消固定·") + String((item && item.name) || id));
      RP_LINES.save(scope, next);
      linesPanelRefresh(runId, nm, card, scope);
      linesPanelMsg((pinned ? "已固定线：" : "已取消固定：") + String((item && item.name) || id));
      return;
    }
    if(act === "fade"){
      if(typeof RP_LINES.isTerminal === "function" &&
         RP_LINES.isTerminal(String((item && item.stage) || ""))){
        linesPanelMsg("该线已是终态：" + String((item && item.name) || id));
        return;
      }
      const fadedInput = Object.assign({}, item, {stage: "淡出"});
      const next = (typeof RP_LINES.applyLines === "function")
        ? RP_LINES.applyLines(ledger, [fadedInput])
        : linesReplaceItem(ledger, Object.assign({}, item, {stage: "淡出"}));
      if(typeof RP_LINES.pushHistory === "function")
        RP_LINES.pushHistory(scope, "淡出事件线·" + String((item && item.name) || id));
      RP_LINES.save(scope, next);
      linesPanelRefresh(runId, nm, card, scope);
      linesPanelMsg("已淡出事件线：" + String((item && item.name) || id));
    }
  });
}
/* ============ 间 · 局外聊天（RP_SPACE 只读讨论台：读当前卡设定/世界书摘要，按聊存本地，不改正文/设定/世界书/历史） ============ */
let SPACE_SENDING = false;
let SPACE_DRAFT = null;
function spaceScopeFor(card, runId, nm){
  const cname = (card && card.name) || nm || "";
  const rid = runId == null ? "imported" : runId;
  /* 与 outline/ledger/calendar/rules 同风格：当前 CHAT 与本卡一致时走 RP_VARS.scopeFor
   * 再把 vars 前缀换成 space 前缀；否则按本卡 runId/name 生成，保证按聊隔离。 */
  let chatMatch = true;
  try{
    if(typeof CHAT !== "undefined" && CHAT){
      if(CHAT.mode === "group" || CHAT.mode === "traverse") chatMatch = false;
      else chatMatch = String(CHAT.name || "") === String(cname) &&
        String(CHAT.runId || "imported") === String(rid);
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(chatMatch && typeof RP_VARS !== "undefined" && RP_VARS &&
       typeof RP_VARS.scopeFor === "function"){
      const vs = String(RP_VARS.scopeFor(card || {name: cname}, {runId: rid, name: cname}) || "");
      const vm = vs.match(/^nd_rp_vars_v1::(.*)$/);
      if(vm){
        const rest = vm[1], sep = rest.indexOf("::");
        if(sep >= 0 && typeof RP_SPACE !== "undefined" && RP_SPACE &&
           typeof RP_SPACE.scopeKey === "function")
          return RP_SPACE.scopeKey(rest.slice(0, sep), rest.slice(sep + 2));
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(typeof RP_SPACE !== "undefined" && RP_SPACE &&
       typeof RP_SPACE.scopeKey === "function")
      return RP_SPACE.scopeKey(rid, cname);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return "nd_rp_space_v1::" + String(rid) + "::" + String(cname);
}
function spaceMetaText(state){
  let n = 0;
  try{
    if(typeof RP_SPACE !== "undefined" && RP_SPACE &&
       typeof RP_SPACE.normalizeState === "function"){
      const st = RP_SPACE.normalizeState(state);
      const list = (st && Array.isArray(st.messages)) ? st.messages : [];
      list.forEach(m=>{ if(m && (m.role === "user" || m.role === "assistant")) n++; });
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return "本地记录 " + n + " 条 · 只读工作台";
}
function spaceListHTML(state){
  if(typeof RP_SPACE === "undefined" || !RP_SPACE ||
     typeof RP_SPACE.normalizeState !== "function")
    return `<div class="empty">局外聊天模块未加载</div>`;
  let st = null;
  try{ st = RP_SPACE.normalizeState(state); }
  catch(e){ st = null; }
  const list = (st && Array.isArray(st.messages))
    ? st.messages.filter(m=>m && (m.role === "user" || m.role === "assistant"))
    : [];
  if(!list.length)
    return `<div class="empty">还没有局外讨论记录<br><span style="font-size:calc(12px * var(--fs))">这里只读：只做讨论/查询/分析/建议，不写主线事实，不改正文/设定/世界书，也不写入聊天历史；记录按聊保存在本地。</span></div>`;
  return list.map(m=>{
    const who = m.role === "user" ? "你" : "局外顾问";
    const when = String(m.at == null ? "" : m.at);
    return `<div class="card space-item">`
      + `<div class="meta">${esc(who)}${when ? " · " + esc(when) : ""}</div>`
      + `<div class="kvline space-text">${esc(m.content)}</div>`
      + `</div>`;
  }).join("");
}
function spacePanelMsg(msg){
  const el = document.getElementById("spaceMsg");
  if(el) el.textContent = msg || "";
}
function spaceDraftNode(tag, cls, text){
  if(typeof document === "undefined") return null;
  const el = document.createElement(tag);
  if(cls) el.className = cls;
  if(text != null) el.textContent = String(text);
  return el;
}
function spaceDraftRender(draft, validation){
  if(typeof document === "undefined") return;
  const box = document.getElementById("spaceDraft");
  const applyBtn = document.getElementById("spaceDraftApply");
  const saveBtn = document.getElementById("spaceDraftSave");
  const discardBtn = document.getElementById("spaceDraftDiscard");
  if(box){
    while(box.firstChild) box.removeChild(box.firstChild);
  }
  const ok = !!(draft && validation && validation.ok && validation.draft && validation.draft.card);
  if(applyBtn) applyBtn.disabled = !ok;
  if(saveBtn) saveBtn.disabled = !ok;
  const hasDraft = !!(draft || (validation && validation.errors && validation.errors.length));
  if(discardBtn) discardBtn.disabled = !hasDraft;
  if(!box || !hasDraft) return;
  const card = (draft && draft.card && typeof draft.card === "object")
    ? draft.card
    : ((validation && validation.draft && validation.draft.card) || {});
  const wrap = spaceDraftNode("div", "card space-draft-card");
  if(!wrap) return;
  wrap.appendChild(spaceDraftNode("div", "name",
    "候选卡预览" + (ok ? "" : " · 校验未通过，不可应用")));
  function addLine(label, val){
    const row = spaceDraftNode("div", "kvline");
    if(!row) return;
    const b = spaceDraftNode("b", null, label);
    if(b) row.appendChild(b);
    const v = spaceDraftNode("div", null,
      val == null || val === "" ? "（空）" : String(val));
    if(v) row.appendChild(v);
    wrap.appendChild(row);
  }
  addLine("name", card.name);
  addLine("description", card.description);
  addLine("personality", card.personality);
  addLine("scenario", card.scenario);
  addLine("首句（first_mes）", card.first_mes);
  addLine("备选开场（alternate_greetings）",
    Array.isArray(card.alternate_greetings) && card.alternate_greetings.length
      ? card.alternate_greetings.join(" / ") : "");
  addLine("tags",
    Array.isArray(card.tags) && card.tags.length ? card.tags.join("、") : "");
  const warnings = [];
  function pushWarnings(list){
    if(!Array.isArray(list)) return;
    for(let i = 0; i < list.length; i++){
      if(typeof list[i] === "string" && list[i].trim()) warnings.push(list[i].trim());
    }
  }
  if(draft && Array.isArray(draft.warnings)) pushWarnings(draft.warnings);
  if(validation && Array.isArray(validation.warnings)) pushWarnings(validation.warnings);
  addLine("warnings", warnings.length ? warnings.join("；") : "（无）");
  const errors = (validation && Array.isArray(validation.errors)) ? validation.errors : [];
  if(errors.length){
    const errEl = spaceDraftNode("div", "hint space-draft-errors",
      "校验错误（不可应用）：" + errors.join("；"));
    if(errEl) wrap.appendChild(errEl);
  }
  if(ok){
    const tip = spaceDraftNode("div", "hint",
      "草稿仅预览，点「应用到新卡」或「存为草稿卡」并确认后才会保存；不会修改当前卡、主线或世界书。");
    if(tip) wrap.appendChild(tip);
  }
  box.appendChild(wrap);
}
function spaceDraftSet(draft, validation){
  SPACE_DRAFT = {draft: draft || null, validation: validation || null};
  spaceDraftRender(draft, validation);
}
function spaceDraftClear(){
  SPACE_DRAFT = null;
  spaceDraftRender(null, null);
}
function spaceDraftValidateCurrent(){
  if(!SPACE_DRAFT || !SPACE_DRAFT.draft) return null;
  if(typeof RP_SPACE === "undefined" || !RP_SPACE ||
     typeof RP_SPACE.validateDraft !== "function") return null;
  let v = null;
  try{ v = RP_SPACE.validateDraft(SPACE_DRAFT.draft); }catch(e){ v = null; }
  if(!v || !v.ok) return null;
  SPACE_DRAFT.validation = v;
  return v;
}
function spaceDraftApplyPatch(){
  const v = spaceDraftValidateCurrent();
  if(!v) return null;
  if(typeof RP_SPACE.buildApplyPatch !== "function") return null;
  let res = null;
  try{ res = RP_SPACE.buildApplyPatch(SPACE_DRAFT.draft); }catch(e){ res = null; }
  if(!res || !res.ok || !res.patch) return null;
  return res.patch;
}
function spaceDraftApplyNew(runId, nm, card){
  const patch = spaceDraftApplyPatch();
  if(!patch){
    spacePanelMsg("应用失败：草稿校验未通过或无法生成应用补丁（未保存）");
    return false;
  }
  if(typeof RP_CARDIMPORT === "undefined" || !RP_CARDIMPORT ||
     typeof RP_CARDIMPORT.normalizeTavern !== "function" ||
     typeof RP_CARDIMPORT.add !== "function"){
    spacePanelMsg("应用失败：建卡/导入卡模块未加载（未保存）");
    return false;
  }
  const name = String(patch.name || "").trim();
  if(!name){
    spacePanelMsg("应用失败：草稿缺少 name（未保存）");
    return false;
  }
  let existing = null;
  try{
    if(typeof RP_CARDIMPORT.find === "function") existing = RP_CARDIMPORT.find(name);
  }catch(e){ existing = null; }
  if(existing){
    spacePanelMsg("应用失败：已有同名卡「" + name + "」，请修改草稿名字后再试（未保存）");
    return false;
  }
  let ok = false;
  try{
    if(typeof window !== "undefined" && typeof window.confirm === "function")
      ok = window.confirm("确认把候选卡草稿「" + name + "」应用为一张新卡？只新建卡片，不修改当前卡、主线或世界书。");
  }catch(e){ ok = false; }
  if(!ok){ spacePanelMsg("已取消应用新卡"); return false; }
  try{
    const built = RP_CARDIMPORT.normalizeTavern(patch);
    if(!built || !built.name){
      spacePanelMsg("应用失败：卡片转换失败（未保存）");
      return false;
    }
    const added = RP_CARDIMPORT.add(built);
    if(!added){
      spacePanelMsg("应用失败：保存新卡失败");
      return false;
    }
    let verified = null;
    try{
      if(typeof RP_CARDIMPORT.find === "function") verified = RP_CARDIMPORT.find(built.name);
    }catch(e){ verified = null; }
    if(!verified){
      spacePanelMsg("应用失败：写入后未找到新卡（未保存成功）");
      return false;
    }
    spacePanelMsg("已应用为新卡「" + built.name + "」（保存在导入卡库，未修改当前卡、主线或世界书）");
    return true;
  }catch(e){
    spacePanelMsg("应用失败：" + ((e && e.message) || e || "未知错误"));
    return false;
  }
}
function spaceDraftCustomCard(patch){
  const tags = Array.isArray(patch.tags) ? patch.tags.slice() : [];
  const alts = Array.isArray(patch.alternate_greetings) ? patch.alternate_greetings.slice() : [];
  const fields = {};
  if(patch.description) fields.core_identity = patch.description;
  if(patch.personality) fields.core_traits = patch.personality;
  if(patch.scenario) fields.scenario = patch.scenario;
  if(tags.length) fields.tags = tags.slice();
  return {
    id: "space_draft_" + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36),
    name: String(patch.name || "").trim(),
    novel: tags[0] || "间 · 草稿卡",
    fields: fields,
    greeting: String(patch.first_mes || ""),
    altGreetings: alts,
    exampleDialogue: "",
    scenario: String(patch.scenario || ""),
    first_mes: String(patch.first_mes || ""),
    alternate_greetings: alts,
    tags: tags,
    draft: true,
    draftFrom: "space",
    createdAt: Date.now()
  };
}
function spaceDraftSaveCard(runId, nm, card){
  const patch = spaceDraftApplyPatch();
  if(!patch){
    spacePanelMsg("保存失败：草稿校验未通过或无法生成应用补丁（未保存）");
    return false;
  }
  if(typeof RP_WRITER === "undefined" || !RP_WRITER ||
     typeof RP_WRITER.getCustomChars !== "function" ||
     typeof RP_WRITER.saveCustomChars !== "function"){
    spacePanelMsg("保存失败：自创卡模块未加载（未保存）");
    return false;
  }
  const name = String(patch.name || "").trim();
  if(!name){
    spacePanelMsg("保存失败：草稿缺少 name（未保存）");
    return false;
  }
  let existing = null;
  try{
    if(typeof RP_WRITER.findCustom === "function") existing = RP_WRITER.findCustom(name);
  }catch(e){ existing = null; }
  if(existing){
    spacePanelMsg("保存失败：自创卡库已有同名卡「" + name + "」，请修改草稿名字后再试（未保存）");
    return false;
  }
  let ok = false;
  try{
    if(typeof window !== "undefined" && typeof window.confirm === "function")
      ok = window.confirm("确认把候选卡草稿「" + name + "」存为自创草稿卡？不会修改当前卡、主线或世界书。");
  }catch(e){ ok = false; }
  if(!ok){ spacePanelMsg("已取消存为草稿卡"); return false; }
  try{
    const list = RP_WRITER.getCustomChars();
    const nextList = Array.isArray(list) ? list.slice() : [];
    const draftCard = spaceDraftCustomCard(patch);
    nextList.unshift(draftCard);
    RP_WRITER.saveCustomChars(nextList);
    let verified = false;
    try{
      const after = RP_WRITER.getCustomChars();
      verified = Array.isArray(after) && after.some(c=>c && String(c.id || "") === draftCard.id);
    }catch(e){ verified = false; }
    if(!verified){
      spacePanelMsg("保存失败：写入后未找到草稿卡（未保存成功）");
      return false;
    }
    spacePanelMsg("已存为草稿卡「" + name + "」（保存在自创卡库并标记 draft，未修改当前卡、主线或世界书）");
    return true;
  }catch(e){
    spacePanelMsg("保存失败：" + ((e && e.message) || e || "未知错误"));
    return false;
  }
}
function spacePanelRefresh(runId, nm, card, scope){
  if(typeof RP_SPACE === "undefined" || !RP_SPACE) return null;
  const sc = scope || spaceScopeFor(card, runId, nm);
  let state = null;
  try{ state = RP_SPACE.load(sc); }
  catch(e){ console.warn('[fusheng]', e && e.message || e); }
  const metaEl = document.getElementById("spaceMeta");
  const listEl = document.getElementById("spaceList");
  if(metaEl) metaEl.textContent = spaceMetaText(state);
  if(listEl) listEl.innerHTML = spaceListHTML(state);
  return state;
}
function spaceResolveCfg(){
  function pick(c){
    if(!c || typeof c !== "object") return null;
    const base = String(c.base || "").trim();
    const key = String(c.key || "").trim();
    const model = String(c.model || "").trim();
    if(!base || !key || !model) return null;
    return Object.assign({}, c, {base: base, key: key, model: model});
  }
  try{
    if(typeof RP_LLM !== "undefined" && RP_LLM && typeof RP_LLM.resolve === "function"){
      const r = pick(RP_LLM.resolve("assist"));
      if(r) return r;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(typeof LLM !== "undefined" && LLM && typeof LLM.resolve === "function"){
      const r = pick(LLM.resolve("assist"));
      if(r) return r;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(typeof RP_LLM !== "undefined" && RP_LLM && typeof RP_LLM.config === "function"){
      const r = pick(RP_LLM.config());
      if(r) return r;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(typeof LLM !== "undefined" && LLM && typeof LLM.config === "function"){
      const r = pick(LLM.config());
      if(r) return r;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(typeof getCfg === "function"){
      const r = pick(getCfg());
      if(r) return r;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return null;
}
function spacePanelBind(runId, nm, card){
  if(typeof RP_SPACE === "undefined" || !RP_SPACE) return;
  const scope = spaceScopeFor(card, runId, nm);
  spaceDraftClear();
  spacePanelRefresh(runId, nm, card, scope);
  const sendBtn = document.getElementById("spaceSend");
  const clearBtn = document.getElementById("spaceClear");
  const inputEl = document.getElementById("spaceInput");
  const send = async ()=>{
    if(SPACE_SENDING) return;
    if(typeof RP_SPACE === "undefined" || !RP_SPACE){ spacePanelMsg("局外聊天模块未加载"); return; }
    const text = inputEl ? String(inputEl.value || "").trim() : "";
    if(!text){ spacePanelMsg("请输入想讨论或查询的内容"); return; }
    let intent = "answer";
    try{
      if(typeof RP_SPACE.classifyIntent === "function") intent = String(RP_SPACE.classifyIntent(text) || "answer");
    }catch(e){ console.warn('[fusheng]', e && e.message || e); intent = "answer"; }
    const cfg = spaceResolveCfg();
    if(!cfg || !cfg.base || !cfg.key || !cfg.model){
      try{
        if(typeof llmNeedCfg === "function") llmNeedCfg("assist");
      }catch(e){ console.warn('[fusheng]', e && e.message || e); }
      spacePanelMsg("还没设置小助手模型，请去设置补地址、Key 和模型");
      return;
    }
    if(typeof RP_NET === "undefined" || !RP_NET || typeof RP_NET.complete !== "function"){
      spacePanelMsg("局外聊天失败：模型网络模块未加载");
      return;
    }
    let contextText = "";
    try{ contextText = RP_SPACE.buildContext(card || {}); }
    catch(e){ console.warn('[fusheng]', e && e.message || e); contextText = ""; }
    if(intent === "draft_card"){
      if(typeof RP_SPACE.buildDraftMessages !== "function" ||
         typeof RP_SPACE.parseDraftReply !== "function" ||
         typeof RP_SPACE.validateDraft !== "function" ||
         typeof RP_SPACE.buildApplyPatch !== "function"){
        spacePanelMsg("草稿生成失败：候选卡草稿模块未加载");
        return;
      }
      let draftMsgs = [];
      try{ draftMsgs = RP_SPACE.buildDraftMessages(card || {}, text, contextText); }
      catch(e){ console.warn('[fusheng]', e && e.message || e); draftMsgs = []; }
      if(!draftMsgs || !draftMsgs.length){ spacePanelMsg("请输入想生成草稿卡的内容"); return; }
      const draftOldLabel = sendBtn ? String(sendBtn.textContent || "发送") : "发送";
      SPACE_SENDING = true;
      if(sendBtn){
        sendBtn.disabled = true;
        sendBtn.textContent = "拟稿中…";
      }
      spacePanelMsg("正在生成候选卡草稿…");
      try{
        const reply = await RP_NET.complete(cfg, draftMsgs, 0.5, null, {maxTokens:1500});
        const raw = String(reply == null ? "" : reply).trim();
        if(!raw || raw === "(空回复)"){
          spacePanelMsg("草稿生成失败：模型返回为空，请稍后重试");
          return;
        }
        const parsed = RP_SPACE.parseDraftReply(raw);
        if(!parsed){
          spaceDraftSet(null, {ok: false, errors: ["无法解析为草稿 JSON"], warnings: []});
          spacePanelMsg("草稿生成失败：模型未返回有效 JSON 草稿");
          return;
        }
        const validation = RP_SPACE.validateDraft(parsed);
        spaceDraftSet(parsed, validation);
        if(validation && validation.ok){
          spacePanelMsg("已生成候选卡草稿（仅预览，尚未保存；确认后才可应用到新卡或存为草稿卡）");
        }else{
          const errs = (validation && Array.isArray(validation.errors)) ? validation.errors : ["格式错误"];
          spacePanelMsg("候选卡草稿校验未通过（不可应用）：" + errs.join("；"));
        }
      }catch(e){
        spacePanelMsg("草稿生成失败：" + ((e && e.message) || e || "未知错误"));
      }finally{
        SPACE_SENDING = false;
        if(sendBtn){
          sendBtn.disabled = false;
          sendBtn.textContent = draftOldLabel;
        }
      }
      return;
    }
    const state = RP_SPACE.load(scope);
    const msgs = RP_SPACE.buildMessages(state, text, contextText);
    if(!msgs || !msgs.length){ spacePanelMsg("请输入想讨论或查询的内容"); return; }
    const oldLabel = sendBtn ? String(sendBtn.textContent || "发送") : "发送";
    SPACE_SENDING = true;
    if(sendBtn){
      sendBtn.disabled = true;
      sendBtn.textContent = "思考中…";
    }
    spacePanelMsg("正在请教小助手…");
    try{
      const reply = await RP_NET.complete(cfg, msgs, 0.6, null, {maxTokens:1000});
      const answer = String(reply == null ? "" : reply).trim();
      if(!answer || answer === "(空回复)"){
        spacePanelMsg("局外聊天失败：模型返回为空，请稍后重试");
        return;
      }
      const at = new Date().toISOString();
      let next = RP_SPACE.appendMessage(RP_SPACE.load(scope), "user", text, at);
      next = RP_SPACE.appendMessage(next, "assistant", answer, at);
      RP_SPACE.save(scope, next);
      if(typeof theaterReplyDispatch === "function") theaterReplyDispatch(answer, {
        speaker: (card && card.name) || nm || "局外顾问",
        source: "space",
        card: card || null
      });
      if(inputEl) inputEl.value = "";
      spacePanelRefresh(runId, nm, card, scope);
      spacePanelMsg("已收到回答（仅保存在本聊的局外讨论记录，不改主线）");
    }catch(e){
      spacePanelMsg("局外聊天失败：" + ((e && e.message) || e || "未知错误"));
    }finally{
      SPACE_SENDING = false;
      if(sendBtn){
        sendBtn.disabled = false;
        sendBtn.textContent = oldLabel;
      }
    }
  };
  if(sendBtn) sendBtn.addEventListener("click", send);
  const applyBtn = document.getElementById("spaceDraftApply");
  if(applyBtn && applyBtn.addEventListener){
    applyBtn.addEventListener("click", ()=>{ spaceDraftApplyNew(runId, nm, card); });
  }
  const saveDraftBtn = document.getElementById("spaceDraftSave");
  if(saveDraftBtn && saveDraftBtn.addEventListener){
    saveDraftBtn.addEventListener("click", ()=>{ spaceDraftSaveCard(runId, nm, card); });
  }
  const discardBtn = document.getElementById("spaceDraftDiscard");
  if(discardBtn && discardBtn.addEventListener){
    discardBtn.addEventListener("click", ()=>{
      spaceDraftClear();
      spacePanelMsg("已丢弃候选卡草稿（未保存任何改动）");
    });
  }
  if(clearBtn) clearBtn.addEventListener("click", ()=>{
    if(typeof RP_SPACE === "undefined" || !RP_SPACE) return;
    let ok = false;
    try{
      if(typeof window !== "undefined" && typeof window.confirm === "function")
        ok = window.confirm("确认清空当前聊的局外讨论记录？此操作不影响正文、聊天历史、世界书与设定。");
    }catch(e){ ok = false; }
    if(!ok){ spacePanelMsg("已取消清空"); return; }
    try{ RP_SPACE.clear(scope); }
    catch(e){ console.warn('[fusheng]', e && e.message || e); }
    spaceDraftClear();
    spacePanelRefresh(runId, nm, card, scope);
    spacePanelMsg("已清空当前聊的局外讨论记录（不影响正文、历史、世界书与设定）");
  });
}
/* ============ 小剧场 · 棱（RP_THEATER 独立番外：读当前卡设定/世界书摘要与最近正文，生成独立短篇，按聊存本地，不写主线） ============ */
let THEATER_SENDING = false;
function theaterScopeFor(card, runId, nm){
  const cname = (card && card.name) || nm || "";
  const rid = runId == null ? "imported" : runId;
  /* 与 outline/ledger/calendar/rules/space 同风格：当前 CHAT 与本卡一致时走 RP_VARS.scopeFor
   * 再把 vars 前缀换成 theater 前缀；否则按本卡 runId/name 生成，保证按聊隔离。 */
  let chatMatch = true;
  try{
    if(typeof CHAT !== "undefined" && CHAT){
      if(CHAT.mode === "group" || CHAT.mode === "traverse") chatMatch = false;
      else chatMatch = String(CHAT.name || "") === String(cname) &&
        String(CHAT.runId || "imported") === String(rid);
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(chatMatch && typeof RP_VARS !== "undefined" && RP_VARS &&
       typeof RP_VARS.scopeFor === "function"){
      const vs = String(RP_VARS.scopeFor(card || {name: cname}, {runId: rid, name: cname}) || "");
      const vm = vs.match(/^nd_rp_vars_v1::(.*)$/);
      if(vm){
        const rest = vm[1], sep = rest.indexOf("::");
        if(sep >= 0 && typeof RP_THEATER !== "undefined" && RP_THEATER &&
           typeof RP_THEATER.scopeKey === "function")
          return RP_THEATER.scopeKey(rest.slice(0, sep), rest.slice(sep + 2));
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(typeof RP_THEATER !== "undefined" && RP_THEATER &&
       typeof RP_THEATER.scopeKey === "function")
      return RP_THEATER.scopeKey(rid, cname);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return "nd_rp_theater_v1::" + String(rid) + "::" + String(cname);
}
function theaterRecentText(runId, nm){
  const key = "nd_chat_" + String(runId == null ? "" : runId) + "_" + String(nm == null ? "" : nm);
  try{
    if(typeof RP_AIFILL !== "undefined" && RP_AIFILL && typeof RP_AIFILL._recentChatCtx === "function"){
      const t = RP_AIFILL._recentChatCtx(6, key);
      if(t) return String(t).slice(-1500);
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(typeof outlineRecentText === "function"){
      const t = outlineRecentText(runId, nm);
      if(t) return String(t).slice(-1500);
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return "";
}
function theaterMetaText(state){
  let n = 0;
  try{
    if(typeof RP_THEATER !== "undefined" && RP_THEATER &&
       typeof RP_THEATER.normalizeState === "function"){
      const st = RP_THEATER.normalizeState(state);
      const list = (st && Array.isArray(st.items)) ? st.items : [];
      n = list.length;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return "本地小剧场 " + n + " 篇 · 独立番外";
}
/* RP_PCOMMENTS_UI 复用：只对带 pcomments 的正文容器调用 decorate；
 * 关闭/无数据/模块缺失时零变化，评论内容不进 innerHTML，marker 由 app_pcomments 清理。 */
function decorateScenePcommentsEl(el, content, pcomments){
  if(!el) return 0;
  try{
    if(typeof RP_PCOMMENTS_UI === "undefined" || !RP_PCOMMENTS_UI ||
       typeof RP_PCOMMENTS_UI.decorate !== "function") return 0;
    if(!pcomments || !Array.isArray(pcomments.items) || !pcomments.items.length) return 0;
    return RP_PCOMMENTS_UI.decorate(el, {content: String(content == null ? "" : content), pcomments: pcomments});
  }catch(e){ console.warn('[fusheng]', e && e.message || e); return 0; }
}
function theaterDecorateCandPcomments(el, cands){
  if(!el || typeof el.querySelectorAll !== "function" || !Array.isArray(cands)) return;
  let nodes = [];
  try{ nodes = el.querySelectorAll("[data-theater-pc-idx]"); }catch(e){ nodes = []; }
  for(let i = 0; i < nodes.length; i++){
    const node = nodes[i];
    if(!node || typeof node.getAttribute !== "function") continue;
    const idx = parseInt(String(node.getAttribute("data-theater-pc-idx") || ""), 10);
    if(!isFinite(idx)) continue;
    let hit = null;
    for(let j = 0; j < cands.length; j++){
      const c = cands[j];
      if(c && Number(c.idx) === idx){ hit = c; break; }
    }
    if(hit && hit.pcomments && Array.isArray(hit.pcomments.items) && hit.pcomments.items.length)
      decorateScenePcommentsEl(node, hit.content, hit.pcomments);
  }
}
function theaterDecorateListPcomments(el, state){
  if(!el || typeof el.querySelectorAll !== "function") return;
  let list = [];
  try{
    if(typeof RP_THEATER !== "undefined" && RP_THEATER &&
       typeof RP_THEATER.normalizeState === "function"){
      const st = RP_THEATER.normalizeState(state);
      list = (st && Array.isArray(st.items)) ? st.items : [];
    }else if(state && Array.isArray(state.items)){
      list = state.items;
    }
  }catch(e){ list = []; }
  let nodes = [];
  try{ nodes = el.querySelectorAll("[data-theater-pc-id]"); }catch(e){ nodes = []; }
  for(let i = 0; i < nodes.length; i++){
    const node = nodes[i];
    if(!node || typeof node.getAttribute !== "function") continue;
    const id = String(node.getAttribute("data-theater-pc-id") || "");
    if(!id) continue;
    let hit = null;
    for(let j = 0; j < list.length; j++){
      if(list[j] && String(list[j].id) === id){ hit = list[j]; break; }
    }
    if(hit && hit.pcomments && Array.isArray(hit.pcomments.items) && hit.pcomments.items.length)
      decorateScenePcommentsEl(node, hit.content, hit.pcomments);
  }
}
function theaterListHTML(state){
  if(typeof RP_THEATER === "undefined" || !RP_THEATER ||
     typeof RP_THEATER.normalizeState !== "function")
    return `<div class="empty">小剧场模块未加载</div>`;
  let st = null;
  try{ st = RP_THEATER.normalizeState(state); }
  catch(e){ st = null; }
  const list = (st && Array.isArray(st.items)) ? st.items : [];
  if(!list.length)
    return `<div class="empty">还没有小剧场<br><span style="font-size:calc(12px * var(--fs))">独立番外（if 线）：不写入主线事实、聊天历史、记忆、世界书、大纲或账本；记录按聊保存在本地。</span></div>`;
  return list.map(m=>{
    const faceBtn = (m.face && typeof m.face === "object")
      ? `<button class="btn ghost" type="button" data-theater-face-id="${esc(m.id)}">🎭 打开交互面</button>`
      : "";
    return `<details class="card theater-item">`
    + `<summary class="theater-sum">${esc(m.title || "未命名小剧场")}${m.at ? " · " + esc(m.at) : ""}${faceBtn ? " · 含交互面" : ""}</summary>`
    + `<div class="kvline space-text theater-text" data-theater-pc-id="${esc(m.id)}">${esc(m.content)}</div>`
    + `<div class="btnrow" style="margin-top:6px">`
    + faceBtn
    + `<button class="btn ghost" type="button" data-theater-act="delete" data-theater-id="${esc(m.id)}">删除</button>`
    + `</div></details>`;
  }).join("");
}
const THEATER_CFG_KEY = "nd_rp_theater_cfg_v1";
function theaterNormalizeCandCount(v){
  try{
    if(typeof RP_THEATER !== "undefined" && RP_THEATER &&
       typeof RP_THEATER.normalizeCandidateCount === "function")
      return RP_THEATER.normalizeCandidateCount(v);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  const n = Number(v);
  if(!isFinite(n)) return 1;
  const f = Math.floor(n);
  if(f === 5) return 5;
  return Math.max(1, Math.min(3, f));
}
function theaterCandCfgStore(){
  try{
    if(typeof localStorage !== "undefined" && localStorage) return localStorage;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return null;
}
function theaterCandCfgLoad(){
  let n = 1;
  let face = false;
  let direction = "";
  try{
    const ls = theaterCandCfgStore();
    const raw = (ls && typeof ls.getItem === "function") ? ls.getItem(THEATER_CFG_KEY) : null;
    if(raw){
      const parsed = JSON.parse(raw);
      if(parsed && typeof parsed === "object" && !Array.isArray(parsed)){
        n = theaterNormalizeCandCount(parsed.candidates);
        face = parsed.face === true;
        if(typeof parsed.direction === "string")
          direction = parsed.direction.trim().slice(0, 200);
      }
    }
  }catch(e){ n = 1; }
  /* 旧返回形态：return {candidates: n, face: face} */
  return {candidates: n, face: face, direction: direction};
}
function theaterCandCfgSave(cfg){
  const prev = theaterCandCfgLoad();
  const hasCand = !!(cfg && typeof cfg === "object" && Object.prototype.hasOwnProperty.call(cfg, "candidates"));
  const hasFace = !!(cfg && typeof cfg === "object" && Object.prototype.hasOwnProperty.call(cfg, "face"));
  const hasDir = !!(cfg && typeof cfg === "object" && Object.prototype.hasOwnProperty.call(cfg, "direction"));
  const n = theaterNormalizeCandCount(hasCand ? cfg.candidates : prev.candidates);
  const face = hasFace ? (cfg.face === true) : !!prev.face;
  const direction = hasDir
    ? String(cfg.direction == null ? "" : cfg.direction).trim().slice(0, 200)
    : String(prev.direction || "");
  try{
    const ls = theaterCandCfgStore();
    if(ls && typeof ls.setItem === "function")
      ls.setItem(THEATER_CFG_KEY, JSON.stringify({candidates: n, face: face, direction: direction}));
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* 兼容旧版仅含候选数的形态：return {candidates: n} / JSON.stringify({candidates: n})；
   * 旧版 face 合并：return {candidates: n, face: face} / JSON.stringify({candidates: n, face: face})；现与 direction 合并保存 */
  return {candidates: n, face: face, direction: direction};
}
function theaterCandListHTML(cands, fails){
  const list = Array.isArray(cands) ? cands : [];
  const bad = Array.isArray(fails) ? fails : [];
  if(!list.length && !bad.length) return "";
  let out = "";
  if(list.length){
    out += `<div class="meta">已生成 ${esc(String(list.length))} 版候选 · 采用后才保存，换一版会覆盖当前候选</div>`;
  }
  out += list.map(c=>{
    const content = String(c.content || "");
    const excerpt = content.slice(0, 80).replace(/\s+/g, " ");
    const more = content.length > 80 ? "…" : "";
    const faceTag = (c.face && typeof c.face === "object")
      ? ' <span class="tface-tag">含交互面</span>' : "";
    return `<details class="card theater-cand">`
      + `<summary class="theater-sum">候选 ${esc(String(c.idx))} · ${esc(c.title || "")}${faceTag}</summary>`
      + `<div class="meta">${esc(excerpt)}${esc(more)}</div>`
      + `<div class="kvline space-text theater-text" data-theater-pc-idx="${esc(String(c.idx))}">${esc(content)}</div>`
      + `<div class="btnrow" style="margin-top:6px">`
      + `<button class="btn" type="button" data-theater-act="adopt" data-theater-idx="${esc(String(c.idx))}">采用这版</button>`
      + `</div></details>`;
  }).join("");
  out += bad.map(f=>
    `<div class="hint warn theater-cand-fail">${esc(f.label || "候选")} 失败：${esc(f.error || "未知错误")}</div>`
  ).join("");
  return out;
}
function theaterParseFaceReply(raw){
  let content = String(raw == null ? "" : raw);
  let face = null;
  let pcomments = null;
  try{
    if(typeof RP_SELFCHECK !== "undefined" && RP_SELFCHECK && typeof RP_SELFCHECK.stripCheckBlock === "function"){
      const scStripped = RP_SELFCHECK.stripCheckBlock(content);
      if(scStripped && typeof scStripped.text === "string") content = scStripped.text;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(typeof RP_THEATER !== "undefined" && RP_THEATER &&
       typeof RP_THEATER.applyCommentsToCandidate === "function"){
      const pcGot = RP_THEATER.applyCommentsToCandidate({content: content}, content);
      if(pcGot && typeof pcGot.content === "string") content = pcGot.content;
      pcomments = (pcGot && pcGot.pcomments) ? pcGot.pcomments : null;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(typeof RP_THEATER_FACE !== "undefined" && RP_THEATER_FACE){
      if(typeof RP_THEATER_FACE.parseFace === "function"){
        const parsed = RP_THEATER_FACE.parseFace(content);
        if(parsed && parsed.face) face = parsed.face;
      }
      if(typeof RP_THEATER_FACE.stripFace === "function"){
        const stripped = RP_THEATER_FACE.stripFace(content);
        if(stripped && typeof stripped.text === "string") content = stripped.text;
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return {content: content, face: face, pcomments: pcomments};
}
function theaterDirChipsHTML(current){
  let list = [];
  try{
    if(typeof RP_THEATER !== "undefined" && RP_THEATER &&
       Array.isArray(RP_THEATER.DIRECTIONS))
      list = RP_THEATER.DIRECTIONS;
  }catch(e){ list = []; }
  const cur = String(current == null ? "" : current);
  return list.map(d=>{
    const id = String((d && d.id) || "");
    const label = String((d && d.label) || "");
    const on = !!cur && (cur === id || cur === label);
    const cls = on ? "btn ghost theater-dir-chip on" : "btn ghost theater-dir-chip";
    const pressed = on ? "true" : "false";
    return `<button type="button" class="${esc(cls)}" data-theater-dir="${esc(id)}" aria-pressed="${esc(pressed)}">${esc(label)}</button>`;
  }).join("");
}
function theaterFiveListHTML(cards, opts){
  const list = Array.isArray(cards) ? cards : [];
  const o = (opts && typeof opts === "object") ? opts : {};
  const openIdx = Number(o.openIdx || 0);
  const busyIdx = Number(o.busyIdx || 0);
  const notes = (o.notes && typeof o.notes === "object") ? o.notes : {};
  if(!list.length) return "";
  let out = `<div class="meta">五幕候选：共 ${esc(String(list.length))} 篇 · 合格项才可「采用这版」，未采用不会保存</div>`;
  out += list.map(c=>{
    const idx = Number(c && c.idx);
    const valid = !!(c && c.valid === true);
    const content = String((c && c.content) || "");
    const title = String((c && c.title) || "");
    const error = String((c && c.error) || "未通过校验");
    const badge = valid ? "" : `<div class="hint warn theater-cand-fail">第 ${esc(String(idx))} 篇校验未通过：${esc(error)}</div>`;
    const adoptBtn = valid
      ? `<button class="btn" type="button" data-theater-act="adopt-five" data-theater-idx="${esc(String(idx))}">采用这版</button>`
      : `<button class="btn ghost" type="button" disabled>不可采用</button>`;
    const canRefine = !!content.trim();
    const refineOpen = openIdx === idx && canRefine;
    const busy = busyIdx === idx;
    const openAttr = refineOpen ? "" : " hidden";
    const busyAttr = busy ? ' disabled' : '';
    const busyLabel = busy ? "细化中…" : "开始细化";
    const note = String(notes[idx] || "");
    const refineBtn = canRefine
      ? `<button class="btn ghost" type="button" data-theater-act="refine-open" data-theater-idx="${esc(String(idx))}">细化这篇</button>`
      : "";
    const refineBox = refineOpen
      ? `<div class="theater-refine-box" data-theater-refine-box="${esc(String(idx))}"${esc(openAttr)}>`
        + `<div class="field"><label>细化要求（可选，只改第 ${esc(String(idx))} 篇，保留核心事件/关系/视角）</label>`
        + `<input type="text" class="theater-refine-input" data-theater-refine-note="${esc(String(idx))}" maxlength="300" value="${esc(note)}" placeholder="例：更克制一点，不添加新的事件" autocomplete="off"></div>`
        + `<div class="btnrow" style="margin-top:6px">`
        + `<button class="btn" type="button" data-theater-act="refine-go" data-theater-idx="${esc(String(idx))}"${esc(busyAttr)}>${esc(busyLabel)}</button>`
        + `</div></div>`
      : "";
    return `<details class="card theater-cand theater-five-card" open>`
      + `<summary class="theater-sum">第 ${esc(String(idx))} 篇 · ${esc(title || "未命名")}${valid ? "" : ' · <span class="theater-cand-bad">校验未通过</span>'}</summary>`
      + badge
      + `<div class="kvline space-text theater-text" data-theater-pc-idx="${esc(String(idx))}">${esc(content)}</div>`
      + `<div class="btnrow" style="margin-top:6px">`
      + adoptBtn
      + refineBtn
      + `</div>`
      + refineBox
      + `</details>`;
  }).join("");
  return out;
}
function theaterPanelMsg(msg){
  const el = document.getElementById("theaterMsg");
  if(el) el.textContent = msg || "";
}
function theaterPanelRefresh(runId, nm, card, scope){
  if(typeof RP_THEATER === "undefined" || !RP_THEATER) return null;
  const sc = scope || theaterScopeFor(card, runId, nm);
  let state = null;
  try{ state = RP_THEATER.load(sc); }
  catch(e){ console.warn('[fusheng]', e && e.message || e); }
  const metaEl = document.getElementById("theaterMeta");
  const listEl = document.getElementById("theaterList");
  if(metaEl) metaEl.textContent = theaterMetaText(state);
  if(listEl) listEl.innerHTML = theaterListHTML(state);
  if(listEl) theaterDecorateListPcomments(listEl, state);
  return state;
}
function theaterAutoBgm(scope, text){
  try{
    if(text === null || typeof text === "undefined") return;
    const body = String(text);
    if(!body.trim()) return;
    if(typeof RP_BGM_AUTO === "undefined" || !RP_BGM_AUTO) return;
    if(typeof RP_BGM_AUTO.loadAutoCfg === "function"){
      const cfg = RP_BGM_AUTO.loadAutoCfg();
      if(cfg && cfg.enabled === false) return;
    }
    if(typeof RP_BGM_AUTO.isLocked === "function" && RP_BGM_AUTO.isLocked(scope)) return;
    try{
      if(typeof RP_BGM !== "undefined" && RP_BGM &&
         typeof RP_BGM.loadState === "function" &&
         typeof RP_BGM.currentTrack === "function"){
        const cur = RP_BGM.currentTrack(RP_BGM.loadState());
        if(cur) return;
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    if(typeof window === "undefined" || !window ||
       typeof window.dispatchEvent !== "function" ||
       typeof CustomEvent !== "function") return;
    window.dispatchEvent(new CustomEvent("fs:bgm-choice", {
      detail: {scope: scope, fallback: true, text: String(text || "").slice(0, 2000)}
    }));
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function theaterResolveCfg(){
  function pick(c){
    if(!c || typeof c !== "object") return null;
    const base = String(c.base || "").trim();
    const key = String(c.key || "").trim();
    const model = String(c.model || "").trim();
    if(!base || !key || !model) return null;
    return Object.assign({}, c, {base: base, key: key, model: model});
  }
  try{
    if(typeof RP_LLM !== "undefined" && RP_LLM && typeof RP_LLM.resolve === "function"){
      const r = pick(RP_LLM.resolve("assist"));
      if(r) return r;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(typeof LLM !== "undefined" && LLM && typeof LLM.resolve === "function"){
      const r = pick(LLM.resolve("assist"));
      if(r) return r;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(typeof RP_LLM !== "undefined" && RP_LLM && typeof RP_LLM.config === "function"){
      const r = pick(RP_LLM.config());
      if(r) return r;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(typeof LLM !== "undefined" && LLM && typeof LLM.config === "function"){
      const r = pick(LLM.config());
      if(r) return r;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(typeof getCfg === "function"){
      const r = pick(getCfg());
      if(r) return r;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return null;
}
function theaterPanelBind(runId, nm, card){
  if(typeof RP_THEATER === "undefined" || !RP_THEATER) return;
  const scope = theaterScopeFor(card, runId, nm);
  theaterPanelRefresh(runId, nm, card, scope);
  const sendBtn = document.getElementById("theaterSend");
  const rerollBtn = document.getElementById("theaterReroll");
  const clearBtn = document.getElementById("theaterClear");
  const inputEl = document.getElementById("theaterInput");
  const styleEl = document.getElementById("theaterStyle");
  const listEl = document.getElementById("theaterList");
  const candEl = document.getElementById("theaterCandList");
  const candSel = document.getElementById("theaterCandCount");
  const faceOpt = document.getElementById("theaterFaceOpt");
  const dirBlock = document.getElementById("theaterDirBlock");
  const dirChips = document.getElementById("theaterDirChips");
  const dirNone = document.getElementById("theaterDirNone");
  const dirCustom = document.getElementById("theaterDirCustom");
  let theaterCands = [];
  let theaterFive = [];
  let theaterCandPrompt = "";
  let theaterCandAt = "";
  let theaterRefineOpen = 0;
  let theaterRefineBusy = 0;
  let theaterRefineNotes = {};
  function theaterNormalizeDirValue(v){
    const s = String(v == null ? "" : v).trim().slice(0, 200);
    if(!s) return "";
    try{
      if(typeof RP_THEATER !== "undefined" && RP_THEATER &&
         Array.isArray(RP_THEATER.DIRECTIONS)){
        for(let i = 0; i < RP_THEATER.DIRECTIONS.length; i++){
          const d = RP_THEATER.DIRECTIONS[i];
          if(d && (String(d.id) === s || String(d.label) === s))
            return String(d.label) === s ? String(d.id) : s;
        }
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    return s;
  }
  function theaterDirIsBuiltin(v){
    const s = String(v == null ? "" : v);
    if(!s) return false;
    try{
      if(typeof RP_THEATER !== "undefined" && RP_THEATER &&
         Array.isArray(RP_THEATER.DIRECTIONS)){
        for(let i = 0; i < RP_THEATER.DIRECTIONS.length; i++){
          const d = RP_THEATER.DIRECTIONS[i];
          if(d && (String(d.id) === s || String(d.label) === s)) return true;
        }
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    return false;
  }
  let theaterDirection = theaterNormalizeDirValue(theaterCandCfgLoad().direction);
  const renderCands = (cands, fails)=>{
    theaterCands = Array.isArray(cands) ? cands : [];
    theaterFive = [];
    if(candEl) candEl.innerHTML = theaterCandListHTML(theaterCands, fails || []);
    if(candEl) theaterDecorateCandPcomments(candEl, theaterCands);
    if(rerollBtn) rerollBtn.disabled = THEATER_SENDING || !theaterCands.length;
  };
  const renderFive = (cards)=>{
    theaterCands = [];
    theaterFive = Array.isArray(cards) ? cards : [];
    if(candEl)
      candEl.innerHTML = theaterFiveListHTML(theaterFive, {
        openIdx: theaterRefineOpen,
        notes: theaterRefineNotes,
        busyIdx: THEATER_SENDING ? theaterRefineBusy : 0
      });
    if(candEl) theaterDecorateCandPcomments(candEl, theaterFive);
    if(rerollBtn) rerollBtn.disabled = THEATER_SENDING || !theaterFive.length;
  };
  const syncDirUI = (updateCustom)=>{
    const isFive = theaterNormalizeCandCount(candSel ? candSel.value : 1) === 5;
    if(dirBlock){
      dirBlock.hidden = !isFive;
      if(dirBlock.classList) dirBlock.classList.toggle("on", isFive);
    }
    if(dirChips) dirChips.innerHTML = theaterDirChipsHTML(theaterDirection);
    if(dirNone) dirNone.disabled = !theaterDirection;
    if(updateCustom && dirCustom)
      dirCustom.value = theaterDirIsBuiltin(theaterDirection) ? "" : String(theaterDirection || "");
    if(rerollBtn && !THEATER_SENDING)
      rerollBtn.textContent = isFive ? "换一批" : "换一版";
  };
  const applyDirection = (v)=>{
    theaterDirection = theaterNormalizeDirValue(v);
    theaterCandCfgSave({direction: theaterDirection});
    syncDirUI(true);
  };
  if(candSel){
    candSel.value = String(theaterCandCfgLoad().candidates);
    candSel.addEventListener("change", ()=>{
      const saved = theaterCandCfgSave({candidates: candSel.value});
      candSel.value = String(saved.candidates);
      syncDirUI(true);
    });
  }
  if(faceOpt){
    faceOpt.checked = !!theaterCandCfgLoad().face;
    faceOpt.addEventListener("change", ()=>{
      const saved = theaterCandCfgSave({face: !!faceOpt.checked});
      faceOpt.checked = !!saved.face;
    });
  }
  syncDirUI(true);
  if(dirChips){
    dirChips.addEventListener("click", (ev)=>{
      const target = ev && ev.target;
      const chip = (target && typeof target.closest === "function")
        ? target.closest("[data-theater-dir]") : null;
      if(!chip || typeof chip.getAttribute !== "function") return;
      const id = String(chip.getAttribute("data-theater-dir") || "");
      if(!id) return;
      const label = String(chip.textContent || "").trim();
      const same = !!theaterDirection && (theaterDirection === id || theaterDirection === label);
      applyDirection(same ? "" : id);
    });
  }
  if(dirNone) dirNone.addEventListener("click", ()=>{ applyDirection(""); });
  if(dirCustom){
    dirCustom.addEventListener("input", ()=>{
      const v = String(dirCustom.value || "").trim().slice(0, 200);
      theaterDirection = v;
      theaterCandCfgSave({direction: v});
      if(dirChips) dirChips.innerHTML = theaterDirChipsHTML(theaterDirection);
      if(dirNone) dirNone.disabled = !v;
    });
    dirCustom.addEventListener("change", ()=>{
      const v = String(dirCustom.value || "").trim().slice(0, 120);
      dirCustom.value = v;
      applyDirection(v);
    });
  }
  const send = async (isReroll)=>{
    if(THEATER_SENDING) return;
    if(typeof RP_THEATER === "undefined" || !RP_THEATER){ theaterPanelMsg("小剧场模块未加载"); return; }
    const text = inputEl ? String(inputEl.value || "").trim() : "";
    if(!text){ theaterPanelMsg("请输入想看的小剧场需求"); return; }
    const style = styleEl ? String(styleEl.value || "").trim().slice(0, 200) : "";
    const cfg = theaterResolveCfg();
    if(!cfg || !cfg.base || !cfg.key || !cfg.model){
      try{
        if(typeof llmNeedCfg === "function") llmNeedCfg("assist");
      }catch(e){ console.warn('[fusheng]', e && e.message || e); }
      theaterPanelMsg("还没设置小助手模型，请去设置补地址、Key 和模型");
      return;
    }
    if(typeof RP_NET === "undefined" || !RP_NET || typeof RP_NET.complete !== "function"){
      theaterPanelMsg("小剧场生成失败：模型网络模块未加载");
      return;
    }
    const count = theaterNormalizeCandCount(candSel ? candSel.value : 1);
    const faceOn = !!(faceOpt ? faceOpt.checked : theaterCandCfgLoad().face);
    const recent = theaterRecentText(runId, nm);
    let contextText = "";
    try{ contextText = RP_THEATER.buildContext(card || {}, recent); }
    catch(e){ console.warn('[fusheng]', e && e.message || e); contextText = ""; }
    /* 墨提斯之镜（写作自检）separate：小剧场独立生成前先跑一次自检；inline 由 buildMessages 内联注入。 */
    let theaterSelfcheck = "";
    try{
      if(typeof RP !== "undefined" && RP && typeof RP.selfcheckSeparatePrepare === "function"){
        const scR = await RP.selfcheckSeparatePrepare(card || null, [], text, {cfg: cfg}, runId, nm);
        theaterSelfcheck = (scR && scR.text) || "";
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    const oldLabel = sendBtn ? String(sendBtn.textContent || "生成小剧场") : "生成小剧场";
    if(count === 5){
      /* 五幕一次生成（RP_THEATER.FIVE_COUNT = 5）：单次调用产出 5 篇，逐篇校验但不因单篇坏丢全部；
       * 五幕模式不解析交互面数据（交互面开关只对旧单候选/多候选生效）。 */
      const msgsFive = RP_THEATER.buildFiveMessages(text, contextText, {style: style, direction: theaterDirection, card: card || null, runId: runId, name: nm, selfcheckText: theaterSelfcheck});
      if(!msgsFive || !msgsFive.length){ theaterPanelMsg("请输入想看的小剧场需求"); return; }
      if(isReroll){
        theaterFive = [];
        if(candEl) candEl.innerHTML = "";
        if(rerollBtn) rerollBtn.disabled = true;
      }
      theaterRefineOpen = 0;
      theaterRefineBusy = 0;
      theaterRefineNotes = {};
      THEATER_SENDING = true;
      if(sendBtn){
        sendBtn.disabled = true;
        sendBtn.textContent = "生成中…";
      }
      if(rerollBtn) rerollBtn.disabled = true;
      if(candSel) candSel.disabled = true;
      theaterPanelMsg("正在一次生成五幕…");
      try{
        const replyFive = await RP_NET.complete(cfg, msgsFive, 0.8, null, {maxTokens:3000});
        const fiveCards = RP_THEATER.parseFive(replyFive);
        const okCount = RP_THEATER.validFive(fiveCards).length;
        const at = new Date().toISOString();
        theaterCandPrompt = text;
        theaterCandAt = at;
        renderFive(fiveCards);
        if(!okCount){
          let firstErr = "模型返回为空";
          for(let fi = 0; fi < fiveCards.length; fi++){
            const card = fiveCards[fi];
            if(card && !card.valid && card.error){ firstErr = card.error; break; }
          }
          theaterPanelMsg("小剧场生成失败：" + firstErr);
          return;
        }
        theaterPanelMsg("已生成 " + okCount + "/5 篇合格候选：点「采用这版」只保存该篇，或「细化这篇」单独细化；点「换一批」重新生成 5 篇（未采用不会保存）");
      }catch(e){
        theaterPanelMsg("小剧场生成失败：" + ((e && e.message) || e || "未知错误"));
      }finally{
        THEATER_SENDING = false;
        theaterRefineBusy = 0;
        if(sendBtn){
          sendBtn.disabled = false;
          sendBtn.textContent = oldLabel;
        }
        if(candSel) candSel.disabled = false;
        renderFive(theaterFive);
      }
      return;
    }
    if(count <= 1){
      const msgs = faceOn
        ? RP_THEATER.buildMessages(text, contextText, {style: style, face: true, card: card || null, runId: runId, name: nm, selfcheckText: theaterSelfcheck})
        : RP_THEATER.buildMessages(text, contextText, {style: style, card: card || null, runId: runId, name: nm, selfcheckText: theaterSelfcheck});
      if(!msgs || !msgs.length){ theaterPanelMsg("请输入想看的小剧场需求"); return; }
      renderCands([], []);
      THEATER_SENDING = true;
      if(sendBtn){
        sendBtn.disabled = true;
        sendBtn.textContent = "生成中…";
      }
      if(rerollBtn) rerollBtn.disabled = true;
      if(candSel) candSel.disabled = true;
      theaterPanelMsg("正在写小剧场…");
      try{
        const reply = await RP_NET.complete(cfg, msgs, 0.8, null, {maxTokens:1500});
        const got = theaterParseFaceReply(reply);
        const content = String(got.content == null ? "" : got.content).trim();
        if(!content || content === "(空回复)"){
          theaterPanelMsg("小剧场生成失败：模型返回为空，请稍后重试");
          return;
        }
        const at = new Date().toISOString();
        let next;
        if(got.face || got.pcomments){
          const pieceInput = {prompt: text, content: content, at: at, face: got.face};
          if(got.pcomments) pieceInput.pcomments = got.pcomments;
          next = RP_THEATER.addPiece(RP_THEATER.load(scope), pieceInput);
        }else{
          next = RP_THEATER.addPiece(RP_THEATER.load(scope), {prompt: text, content: content, at: at});
        }
        RP_THEATER.save(scope, next);
        if(typeof theaterReplyDispatch === "function") theaterReplyDispatch(content, {
          speaker: (card && card.name) || nm || "小剧场",
          source: "theater",
          card: card || null
        });
        theaterAutoBgm(theaterScopeFor(card, runId, nm), content);
        if(inputEl) inputEl.value = "";
        if(styleEl) styleEl.value = "";
        theaterPanelRefresh(runId, nm, card, scope);
        theaterPanelMsg("已生成并保存在本聊的小剧场列表（独立番外，不写入主线）");
      }catch(e){
        theaterPanelMsg("小剧场生成失败：" + ((e && e.message) || e || "未知错误"));
      }finally{
        THEATER_SENDING = false;
        if(sendBtn){
          sendBtn.disabled = false;
          sendBtn.textContent = oldLabel;
        }
        if(candSel) candSel.disabled = false;
        if(rerollBtn) rerollBtn.disabled = true;
      }
      return;
    }
    const msgsList = [];
    for(let i = 0; i < count; i++){
      const m = faceOn
        ? RP_THEATER.buildMessages(text, contextText, {style: style, variant: i + 1, face: true, card: card || null, runId: runId, name: nm, selfcheckText: theaterSelfcheck})
        : RP_THEATER.buildMessages(text, contextText, {style: style, variant: i + 1, card: card || null, runId: runId, name: nm, selfcheckText: theaterSelfcheck});
      if(m && m.length) msgsList.push(m);
    }
    if(!msgsList.length){ theaterPanelMsg("请输入想看的小剧场需求"); return; }
    if(isReroll){
      theaterCands = [];
      if(candEl) candEl.innerHTML = "";
      if(rerollBtn) rerollBtn.disabled = true;
    }
    THEATER_SENDING = true;
    if(sendBtn){
      sendBtn.disabled = true;
      sendBtn.textContent = "生成中…";
    }
    if(rerollBtn) rerollBtn.disabled = true;
    if(candSel) candSel.disabled = true;
    const labels = [];
    for(let ci = 1; ci <= msgsList.length; ci++) labels.push(String(ci));
    theaterPanelMsg("生成候选 " + labels.join("/") + "…");
    try{
      const results = await Promise.all(msgsList.map((msgsI)=>Promise.resolve()
        .then(()=>RP_NET.complete(cfg, msgsI, 0.8, null, {maxTokens:1500}))
        .then((reply)=>{
          const got = theaterParseFaceReply(reply);
          return {
            title: "",
            prompt: text,
            content: String(got.content == null ? "" : got.content).trim(),
            face: got.face,
            pcomments: got.pcomments,
            error: ""
          };
        }, (e)=>({
          title: "",
          prompt: text,
          content: "",
          error: String((e && e.message) || e || "未知错误")
        }))));
      const at = new Date().toISOString();
      let valid = [];
      try{
        if(typeof RP_THEATER.makeCandidates === "function")
          valid = RP_THEATER.makeCandidates(results, text, at);
      }catch(e){ console.warn('[fusheng]', e && e.message || e); valid = []; }
      const fails = [];
      for(let ri = 0; ri < results.length; ri++){
        const r = results[ri] || {};
        const err = String(r.error || "").trim();
        const body = String(r.content || "").trim();
        if(err || !body || body === "(空回复)" || r.ok === false){
          fails.push({
            label: "候选 " + (ri + 1),
            error: err || (body === "(空回复)" ? "模型返回为空" : "返回为空")
          });
        }
      }
      theaterCandPrompt = text;
      theaterCandAt = at;
      renderCands(valid, fails);
      if(!valid.length){
        const reason = (fails.length && fails[0].error) ? fails[0].error : "模型返回为空";
        theaterPanelMsg("小剧场生成失败：" + reason);
        return;
      }
      theaterPanelMsg("已生成 " + valid.length + " 版候选：点「采用这版」保存到本聊小剧场，或点「换一版」重新生成（未采用不会保存）");
    }catch(e){
      theaterPanelMsg("小剧场生成失败：" + ((e && e.message) || e || "未知错误"));
    }finally{
      THEATER_SENDING = false;
      if(sendBtn){
        sendBtn.disabled = false;
        sendBtn.textContent = oldLabel;
      }
      if(candSel) candSel.disabled = false;
      if(rerollBtn) rerollBtn.disabled = THEATER_SENDING || !theaterCands.length;
    }
  };
  if(sendBtn) sendBtn.addEventListener("click", ()=>{ send(false); });
  if(rerollBtn) rerollBtn.addEventListener("click", ()=>{ send(true); });
  if(candEl && candEl.addEventListener){
    candEl.addEventListener("click", async (ev)=>{
      const target = ev && ev.target;
      const adoptFiveBtn = (target && typeof target.closest === "function")
        ? target.closest('[data-theater-act="adopt-five"]') : null;
      if(adoptFiveBtn){
        if(THEATER_SENDING) return;
        if(typeof RP_THEATER === "undefined" || !RP_THEATER ||
           typeof RP_THEATER.validFive !== "function" ||
           typeof RP_THEATER.addPiece !== "function") return;
        if(typeof adoptFiveBtn.getAttribute !== "function") return;
        const idx = parseInt(String(adoptFiveBtn.getAttribute("data-theater-idx") || ""), 10);
        let picked = null;
        try{
          const okList = RP_THEATER.validFive(theaterFive);
          for(let i = 0; i < okList.length; i++){
            const c = okList[i];
            if(c && Number(c.idx) === idx && c.valid === true && String(c.content || "").trim()){
              picked = c;
              break;
            }
          }
        }catch(e){ console.warn('[fusheng]', e && e.message || e); picked = null; }
        if(!picked || !String(picked.content || "").trim()){
          theaterPanelMsg("采用失败：该篇未通过校验或候选已失效，请重新生成");
          return;
        }
        try{
          const at = theaterCandAt || new Date().toISOString();
          const next = RP_THEATER.addPiece(RP_THEATER.load(scope), {
            title: picked.title || "",
            prompt: theaterCandPrompt || "",
            content: String(picked.content || "").trim(),
            at: at,
            pcomments: picked.pcomments || null
          });
          RP_THEATER.save(scope, next);
          if(typeof theaterReplyDispatch === "function") theaterReplyDispatch(String(picked.content || "").trim(), {
            speaker: (card && card.name) || nm || "小剧场",
            source: "theater-five",
            card: card || null
          });
        }catch(e){
          theaterPanelMsg("采用失败：" + ((e && e.message) || e || "未知错误"));
          return;
        }
        theaterCandPrompt = "";
        theaterCandAt = "";
        theaterFive = [];
        theaterRefineOpen = 0;
        theaterRefineNotes = {};
        renderFive([]);
        if(candEl) candEl.innerHTML = "";
        if(inputEl) inputEl.value = "";
        if(styleEl) styleEl.value = "";
        theaterPanelRefresh(runId, nm, card, scope);
        theaterPanelMsg("已采用并保存在本聊的小剧场列表（独立番外，不写入主线）");
        return;
      }
      const refineOpenBtn = (target && typeof target.closest === "function")
        ? target.closest('[data-theater-act="refine-open"]') : null;
      if(refineOpenBtn){
        if(THEATER_SENDING) return;
        if(typeof refineOpenBtn.getAttribute !== "function") return;
        const idx = parseInt(String(refineOpenBtn.getAttribute("data-theater-idx") || ""), 10);
        if(!idx || !theaterFive.length) return;
        theaterRefineOpen = (theaterRefineOpen === idx) ? 0 : idx;
        renderFive(theaterFive);
        return;
      }
      const btn = (target && typeof target.closest === "function")
        ? target.closest('[data-theater-act="adopt"]') : null;
      if(!btn || THEATER_SENDING) return;
      if(typeof RP_THEATER === "undefined" || !RP_THEATER ||
         typeof RP_THEATER.pickCandidate !== "function") return;
      if(typeof btn.getAttribute !== "function") return;
      const idx = parseInt(String(btn.getAttribute("data-theater-idx") || ""), 10);
      let picked = null;
      try{ picked = RP_THEATER.pickCandidate(theaterCands, idx); }
      catch(e){ console.warn('[fusheng]', e && e.message || e); picked = null; }
      if(!picked || !picked.content){
        theaterPanelMsg("采用失败：候选已失效，请重新生成");
        return;
      }
      try{
        const at = theaterCandAt || new Date().toISOString();
        const next = RP_THEATER.addPiece(RP_THEATER.load(scope), {
          title: picked.title || "",
          prompt: picked.prompt || theaterCandPrompt || "",
          content: picked.content,
          at: at,
          face: picked.face || null,
          pcomments: picked.pcomments || null
        });
        RP_THEATER.save(scope, next);
        if(typeof theaterReplyDispatch === "function") theaterReplyDispatch(String(picked.content || "").trim(), {
          speaker: (card && card.name) || nm || "小剧场",
          source: "theater-candidate",
          card: card || null
        });
      }catch(e){
        theaterPanelMsg("采用失败：" + ((e && e.message) || e || "未知错误"));
        return;
      }
      theaterAutoBgm(theaterScopeFor(card, runId, nm), picked.content);
      theaterCandPrompt = "";
      theaterCandAt = "";
      renderCands([], []);
      if(candEl) candEl.innerHTML = "";
      if(inputEl) inputEl.value = "";
      if(styleEl) styleEl.value = "";
      theaterPanelRefresh(runId, nm, card, scope);
      theaterPanelMsg("已采用并保存在本聊的小剧场列表（独立番外，不写入主线）");
    });
    candEl.addEventListener("click", async (ev)=>{
      const target = ev && ev.target;
      const refineGoBtn = (target && typeof target.closest === "function")
        ? target.closest('[data-theater-act="refine-go"]') : null;
      if(!refineGoBtn) return;
      if(THEATER_SENDING) return;
      if(typeof RP_THEATER === "undefined" || !RP_THEATER ||
         typeof RP_THEATER.buildRefineMessages !== "function" ||
         typeof RP_THEATER.parseRefined !== "function" ||
         typeof RP_THEATER.refineCandidate !== "function") return;
      if(typeof refineGoBtn.getAttribute !== "function") return;
      const idx = parseInt(String(refineGoBtn.getAttribute("data-theater-idx") || ""), 10);
      let targetCard = null;
      for(let i = 0; i < theaterFive.length; i++){
        const c = theaterFive[i];
        if(c && Number(c.idx) === idx && String(c.content || "").trim()){
          targetCard = c;
          break;
        }
      }
      if(!targetCard){
        theaterPanelMsg("细化失败：该篇没有可细化的正文");
        return;
      }
      const note = String(theaterRefineNotes[idx] || "").trim();
      let refineMsgs = null;
      try{ refineMsgs = RP_THEATER.buildRefineMessages(targetCard.content, note); }
      catch(e){ console.warn('[fusheng]', e && e.message || e); refineMsgs = null; }
      if(!refineMsgs || !refineMsgs.length){
        theaterPanelMsg("细化失败：该篇没有可细化的正文");
        return;
      }
      THEATER_SENDING = true;
      theaterRefineBusy = idx;
      if(sendBtn){
        sendBtn.disabled = true;
        sendBtn.textContent = "细化中…";
      }
      if(rerollBtn) rerollBtn.disabled = true;
      if(candSel) candSel.disabled = true;
      renderFive(theaterFive);
      theaterPanelMsg("正在细化第 " + idx + " 篇…");
      try{
        const replyRefine = await RP_NET.complete(cfg, refineMsgs, 0.8, null, {maxTokens:1500});
        const cleaned = RP_THEATER.parseRefined(replyRefine);
        theaterFive = RP_THEATER.refineCandidate(theaterFive, idx, cleaned);
        delete theaterRefineNotes[idx];
        theaterRefineOpen = 0;
        renderFive(theaterFive);
        theaterPanelMsg("已细化第 " + idx + " 篇（未自动保存，点「采用这版」保存）");
      }catch(e){
        theaterPanelMsg("细化失败：" + ((e && e.message) || e || "未知错误"));
      }finally{
        THEATER_SENDING = false;
        theaterRefineBusy = 0;
        if(sendBtn){
          sendBtn.disabled = false;
          sendBtn.textContent = "生成小剧场";
        }
        if(candSel) candSel.disabled = false;
        renderFive(theaterFive);
      }
      return;
    });
    candEl.addEventListener("input", (ev)=>{
      const target = ev && ev.target;
      const noteInput = (target && typeof target.closest === "function")
        ? target.closest("[data-theater-refine-note]") : null;
      if(!noteInput || typeof noteInput.getAttribute !== "function") return;
      const idx = parseInt(String(noteInput.getAttribute("data-theater-refine-note") || ""), 10);
      if(!idx) return;
      theaterRefineNotes[idx] = String(noteInput.value || "");
    });
  }
  if(listEl && listEl.addEventListener){
    listEl.addEventListener("click", (ev)=>{
      const target = ev && ev.target;
      const faceBtn = (target && typeof target.closest === "function")
        ? target.closest("[data-theater-face-id]") : null;
      if(faceBtn){
        const fid = (typeof faceBtn.getAttribute === "function")
          ? String(faceBtn.getAttribute("data-theater-face-id") || "") : "";
        if(!fid) return;
        if(typeof RP_THEATER === "undefined" || !RP_THEATER) return;
        let piece = null;
        try{
          const st = RP_THEATER.normalizeState(RP_THEATER.load(scope));
          const items = (st && Array.isArray(st.items)) ? st.items : [];
          for(let i = 0; i < items.length; i++){
            if(items[i] && items[i].id === fid){ piece = items[i]; break; }
          }
        }catch(e){ console.warn('[fusheng]', e && e.message || e); }
        if(!piece || !piece.face){ theaterPanelMsg("该小剧场没有可用的交互面"); return; }
        if(typeof TheaterFaceUI === "undefined" || !TheaterFaceUI ||
           typeof TheaterFaceUI.open !== "function"){
          theaterPanelMsg("交互面模块未加载");
          return;
        }
        try{
          TheaterFaceUI.open({
            face: piece.face,
            scope: scope,
            pieceId: piece.id,
            title: piece.title || ""
          });
        }catch(e){
          console.warn('[fusheng]', e && e.message || e);
          theaterPanelMsg("打开交互面失败：" + ((e && e.message) || e || "未知错误"));
        }
        return;
      }
      const btn = (target && typeof target.closest === "function")
        ? target.closest('[data-theater-act="delete"]') : null;
      if(!btn) return;
      const id = (typeof btn.getAttribute === "function")
        ? String(btn.getAttribute("data-theater-id") || "") : "";
      if(!id) return;
      if(typeof RP_THEATER === "undefined" || !RP_THEATER) return;
      try{
        const next = RP_THEATER.removePiece(RP_THEATER.load(scope), id);
        RP_THEATER.save(scope, next);
      }catch(e){ console.warn('[fusheng]', e && e.message || e); }
      theaterPanelRefresh(runId, nm, card, scope);
      theaterPanelMsg("已删除小剧场 " + id);
    });
  }
  if(clearBtn) clearBtn.addEventListener("click", ()=>{
    if(typeof RP_THEATER === "undefined" || !RP_THEATER) return;
    let ok = false;
    try{
      if(typeof window !== "undefined" && typeof window.confirm === "function")
        ok = window.confirm("确认清空当前聊的小剧场列表？此操作不影响正文、聊天历史、记忆、世界书、大纲与账本。");
    }catch(e){ ok = false; }
    if(!ok){ theaterPanelMsg("已取消清空"); return; }
    try{ RP_THEATER.clear(scope); }
    catch(e){ console.warn('[fusheng]', e && e.message || e); }
    theaterPanelRefresh(runId, nm, card, scope);
    theaterPanelMsg("已清空当前聊的小剧场列表（不影响主线内容）");
  });
}
/* ============ GM 调度台 / 暗线池（RP_EVENTS + RP_DARKLINES：本地管理，不写聊天历史、不调模型） ============ */
function gmScopeFor(card, runId, nm, kind){
  const cname = (card && card.name) || nm || "";
  const rid = runId == null ? "imported" : runId;
  const isDark = kind === "darklines";
  const mod = isDark
    ? ((typeof RP_DARKLINES !== "undefined" && RP_DARKLINES) ? RP_DARKLINES : null)
    : ((typeof RP_EVENTS !== "undefined" && RP_EVENTS) ? RP_EVENTS : null);
  const prefix = isDark ? "nd_rp_darklines_v1::" : "nd_rp_events_v1::";
  /* 与 prompt.js 的 _eventsScopeFor / _darkScopeFor 同口径：当前 CHAT 与本卡一致时
   * 优先把 RP_VARS.scopeFor 的 vars 前缀换成 events/darklines 前缀；否则回落到
   * 模块 scopeKey(rid, cname)。群聊/穿越不走单卡变量仓，直接按本卡 runId/name。 */
  let chatMatch = true;
  try{
    if(typeof CHAT !== "undefined" && CHAT){
      if(CHAT.mode === "group" || CHAT.mode === "traverse") chatMatch = false;
      else chatMatch = String(CHAT.name || "") === String(cname) &&
        String(CHAT.runId || "imported") === String(rid);
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(chatMatch && typeof RP_VARS !== "undefined" && RP_VARS &&
       typeof RP_VARS.scopeFor === "function"){
      const vs = String(RP_VARS.scopeFor(card || {name: cname}, {runId: rid, name: cname}) || "");
      const vm = vs.match(/^nd_rp_vars_v1::(.*)$/);
      if(vm){
        const rest = vm[1], sep = rest.indexOf("::");
        if(sep >= 0 && mod && typeof mod.scopeKey === "function")
          return mod.scopeKey(rest.slice(0, sep), rest.slice(sep + 2));
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(mod && typeof mod.scopeKey === "function")
      return mod.scopeKey(rid, cname);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return prefix + String(rid) + "::" + String(cname);
}
function eventsScopeFor(card, runId, nm){ return gmScopeFor(card, runId, nm, "events"); }
function darklinesScopeFor(card, runId, nm){ return gmScopeFor(card, runId, nm, "darklines"); }
function gmEventsEnsureState(scope){
  if(typeof RP_EVENTS === "undefined" || !RP_EVENTS) return null;
  let state = null;
  try{ state = RP_EVENTS.load(scope); }
  catch(e){ console.warn('[fusheng]', e && e.message || e); state = null; }
  if(!state) return null;
  /* 池列表为空时补回模块默认池（不破坏 DEFAULT_POOLS，保留 active/history/usedOnce/cooldowns） */
  if(!Array.isArray(state.pools) || !state.pools.length){
    let base = null;
    try{
      if(typeof RP_EVENTS.resetState === "function") base = RP_EVENTS.resetState();
      else if(Array.isArray(RP_EVENTS.DEFAULT_POOLS)){
        base = {version: 1, pools: JSON.parse(JSON.stringify(RP_EVENTS.DEFAULT_POOLS)),
          active: null, history: [], usedOnce: [], cooldowns: {}, updatedAt: ""};
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); base = null; }
    if(base && Array.isArray(base.pools) && base.pools.length){
      const next = Object.assign({}, state, {
        pools: base.pools,
        active: (state.active != null ? state.active : base.active),
        history: Array.isArray(state.history) ? state.history : base.history,
        usedOnce: Array.isArray(state.usedOnce) ? state.usedOnce : base.usedOnce,
        cooldowns: (state.cooldowns && typeof state.cooldowns === "object") ? state.cooldowns : base.cooldowns,
        updatedAt: state.updatedAt || base.updatedAt || ""
      });
      try{ state = RP_EVENTS.save(scope, next) || next; }
      catch(e){ console.warn('[fusheng]', e && e.message || e); state = next; }
    }
  }
  return state;
}
function gmEventsPoolById(state, id){
  const pools = (state && Array.isArray(state.pools)) ? state.pools : [];
  const target = String(id == null ? "" : id);
  if(!target) return null;
  for(let i = 0; i < pools.length; i++){
    if(pools[i] && String(pools[i].id || "") === target) return pools[i];
  }
  return null;
}
function gmClampPoolWeight(v){
  if(v == null || String(v).trim() === "") return 1;
  let n = Number(v);
  if(!isFinite(n)) return 1;
  if(n < 0.1) n = 0.1;
  if(n > 100) n = 100;
  return n;
}
function gmPoolEventListHTML(pool, selectedId){
  const pid = String((pool && pool.id) || "");
  const evs = (pool && Array.isArray(pool.events)) ? pool.events : [];
  const open = pid === String(selectedId == null ? "" : selectedId) ? " open" : "";
  const rows = evs.length ? evs.map(ev=>{
    const evId = String((ev && ev.id) || "");
    const tags = (ev && Array.isArray(ev.tags)) ? ev.tags : [];
    const once = !!(ev && ev.once);
    const cd = (ev && ev.cooldown != null) ? ev.cooldown : 0;
    const weight = (ev && ev.weight != null) ? ev.weight : 1;
    return `<div class="card gm-event-row">`
      + `<div class="kvline"><b>${esc((ev && ev.title) || "未命名事件")}</b>`
      + ` <span class="meta">${esc(once ? "一次性" : "可重复")}`
      + ` · 冷却 ${esc(String(cd))} 轮 · 权重 ${esc(String(weight))}</span></div>`
      + `<div class="kvline gm-event-text">${esc((ev && ev.text) || "")}</div>`
      + (tags.length ? `<div class="meta">标签：${esc(tags.join("、"))}</div>` : "")
      + `<div class="btnrow" style="margin-top:6px">`
      + `<button class="btn ghost" type="button" data-gm-event-act="delete" data-pool-id="${esc(pid)}" data-event-id="${esc(evId)}">删除</button>`
      + `</div></div>`;
  }).join("") : `<div class="hint">该池暂无事件</div>`;
  return `<details class="gm-pool-events" data-gm-pool-events="${esc(pid)}"${open}>`
    + `<summary>事件列表（${esc(String(evs.length))} 条）</summary>`
    + `<div class="gm-event-list">${rows}</div></details>`;
}
function gmEventsPoolHTML(state, selectedId){
  if(typeof RP_EVENTS === "undefined" || !RP_EVENTS ||
     typeof RP_EVENTS.poolStats !== "function")
    return `<div class="empty">事件模块未加载</div>`;
  let rows = [];
  try{ rows = RP_EVENTS.poolStats(state) || []; }
  catch(e){ console.warn('[fusheng]', e && e.message || e); rows = []; }
  if(!rows.length) return `<div class="hint">事件池为空</div>`;
  const sel = String(selectedId == null ? "" : selectedId);
  return `<div class="gm-pool-list">` + rows.map(p=>{
    const pid = String((p && p.id) || "");
    const raw = gmEventsPoolById(state, pid);
    const enabled = !(p && p.enabled === false);
    const name = (p && p.name) || pid;
    const count = (p && p.enabledEventCount != null) ? p.enabledEventCount : 0;
    const total = (p && p.totalEvents != null) ? p.totalEvents
      : ((raw && Array.isArray(raw.events)) ? raw.events.length : 0);
    const weight = (p && p.weight != null) ? p.weight : 1;
    return `<div class="kvline gm-pool-row" data-gm-pool="${esc(pid)}">`
      + `<label class="gm-pool-label"><input type="checkbox" data-gm-pool-toggle="1" data-pool-id="${esc(pid)}"${enabled ? " checked" : ""}> <b>${esc(name)}</b></label>`
      + ` <span class="kv">启用事件 ${esc(String(count))}/${esc(String(total))}</span>`
      + ` <label class="kv gm-pool-weight-wrap">权重 <input class="gm-pool-weight" type="number" min="0.1" max="100" step="0.1" value="${esc(String(weight))}" data-gm-pool-weight="1" data-pool-id="${esc(pid)}"></label>`
      + ` <span class="kv">${esc(enabled ? "启用" : "停用")}</span>`
      + gmPoolEventListHTML(raw || {id: pid, events: []}, sel)
      + `</div>`;
  }).join("") + `</div>`;
}
function gmEventsPoolSelectHTML(state, selectedId){
  const pools = (state && Array.isArray(state.pools)) ? state.pools : [];
  if(!pools.length) return `<option value="">（暂无事件池）</option>`;
  const sel = String(selectedId == null ? "" : selectedId);
  return pools.map(p=>{
    const id = String((p && p.id) || "");
    if(!id) return "";
    const name = (p && p.name) || id;
    return `<option value="${esc(id)}"${id === sel ? " selected" : ""}>${esc(name)}${p && p.enabled === false ? "（停用）" : ""}</option>`;
  }).join("");
}
function gmActiveEventHTML(active){
  if(!active) return `<div class="hint">当前无抽中事件（无事件）。</div>`;
  return `<div class="card gm-active-card">`
    + `<div class="name">${esc(active.title || "未命名事件")}</div>`
    + `<div class="kvline">${esc(active.text || "")}</div>`
    + `<div class="meta">阶段：${esc(active.stage || "无事件")}`
    + ` · 窗口：${esc(String(active.window == null ? 0 : active.window))} 轮`
    + ` · 池：${esc(active.poolId || "")}</div>`
    + `</div>`;
}
function gmEventsPanelMsg(msg){
  const el = document.getElementById("gmEventMsg");
  if(el) el.textContent = msg || "";
}
function gmEventsPanelRefresh(runId, nm, card, scope){
  if(typeof RP_EVENTS === "undefined" || !RP_EVENTS) return null;
  const sc = scope || eventsScopeFor(card, runId, nm);
  const state = gmEventsEnsureState(sc);
  const selEl = document.getElementById("gmEventPoolSelect");
  const poolIds = (state && Array.isArray(state.pools))
    ? state.pools.map(p=> String((p && p.id) || "")).filter(Boolean) : [];
  let selectedPool = selEl ? String(selEl.value || "") : "";
  if(!selectedPool || poolIds.indexOf(selectedPool) < 0) selectedPool = poolIds[0] || "";
  const metaEl = document.getElementById("gmEventMeta");
  if(metaEl) metaEl.textContent = "事件池抽签与落地四档 · 按聊本地保存";
  const statsEl = document.getElementById("gmPoolStats");
  if(statsEl) statsEl.innerHTML = gmEventsPoolHTML(state, selectedPool);
  if(selEl){
    selEl.innerHTML = gmEventsPoolSelectHTML(state, selectedPool);
    try{ selEl.value = selectedPool; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
  let active = null;
  try{ active = (typeof RP_EVENTS.activeEvent === "function") ? RP_EVENTS.activeEvent(state) : (state && state.active) || null; }
  catch(e){ console.warn('[fusheng]', e && e.message || e); }
  const activeEl = document.getElementById("gmActive");
  if(activeEl) activeEl.innerHTML = gmActiveEventHTML(active);
  const sumEl = document.getElementById("gmSchedulerSummary");
  if(sumEl){
    let sum = "";
    try{ sum = (typeof RP_EVENTS.schedulerSummary === "function") ? String(RP_EVENTS.schedulerSummary(state) || "") : ""; }
    catch(e){ console.warn('[fusheng]', e && e.message || e); }
    sumEl.textContent = sum;
  }
  ["gmEventLanded", "gmEventBlocked", "gmEventTick"].forEach(id=>{
    const b = document.getElementById(id);
    if(b) b.disabled = !active;
  });
  return state;
}
function gmEventsPanelBind(runId, nm, card){
  if(typeof RP_EVENTS === "undefined" || !RP_EVENTS) return;
  const scope = eventsScopeFor(card, runId, nm);
  gmEventsPanelRefresh(runId, nm, card, scope);
  const panel = document.getElementById("gmEventPanel");
  if(!panel || !panel.addEventListener) return;
  panel.addEventListener("change", (ev)=>{
    const target = ev && ev.target;
    if(!target || typeof target.closest !== "function") return;
    const sel = target.closest("#gmEventPoolSelect");
    const toggle = target.closest("[data-gm-pool-toggle]");
    const weightInput = target.closest("[data-gm-pool-weight]");
    if(!sel && !toggle && !weightInput) return;
    if(typeof RP_EVENTS === "undefined" || !RP_EVENTS){ gmEventsPanelMsg("事件模块未加载"); return; }
    if(sel){
      gmEventsPanelRefresh(runId, nm, card, scope);
      return;
    }
    let state = gmEventsEnsureState(scope);
    if(!state){ gmEventsPanelMsg("读取事件状态失败"); return; }
    const pid = String((toggle || weightInput).getAttribute("data-pool-id") || "");
    const pool = gmEventsPoolById(state, pid);
    if(!pool){ gmEventsPanelMsg("找不到对应事件池"); return; }
    let note = "";
    if(toggle){
      pool.enabled = !!target.checked;
      note = pool.enabled
        ? "已启用事件池《" + String(pool.name || pid) + "》"
        : "已停用事件池《" + String(pool.name || pid) + "》（停用池不参与抽签）";
    }else{
      const clamped = gmClampPoolWeight(weightInput.value);
      pool.weight = clamped;
      try{ weightInput.value = String(clamped); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
      note = "已更新事件池《" + String(pool.name || pid) + "》权重为 " + String(clamped);
    }
    try{ RP_EVENTS.save(scope, state); }
    catch(e){ console.warn('[fusheng]', e && e.message || e); gmEventsPanelMsg("保存事件池失败"); return; }
    gmEventsPanelRefresh(runId, nm, card, scope);
    gmEventsPanelMsg(note);
  });
  panel.addEventListener("click", (ev)=>{
    const target = ev && ev.target;
    const btn = (target && typeof target.closest === "function")
      ? target.closest("[data-gm-event-act]") : null;
    if(!btn || btn.disabled) return;
    if(typeof RP_EVENTS === "undefined" || !RP_EVENTS){ gmEventsPanelMsg("事件模块未加载"); return; }
    const act = String((typeof btn.getAttribute === "function") ? (btn.getAttribute("data-gm-event-act") || "") : "");
    if(act === "add"){
      const val = id => { const el = document.getElementById(id); return el ? String(el.value || "").trim() : ""; };
      const title = val("gmEvTitle");
      const text = val("gmEvText");
      if(!title){ gmEventsPanelMsg("请填写事件标题"); return; }
      if(!text){ gmEventsPanelMsg("请填写事件正文/描述"); return; }
      const poolEl = document.getElementById("gmEventPoolSelect");
      const poolId = poolEl ? String(poolEl.value || "") : "";
      if(!poolId){ gmEventsPanelMsg("请选择要添加事件的事件池"); return; }
      let state = gmEventsEnsureState(scope);
      if(!state){ gmEventsPanelMsg("读取事件状态失败"); return; }
      const pool = gmEventsPoolById(state, poolId);
      if(!pool){ gmEventsPanelMsg("找不到所选事件池"); return; }
      if(!Array.isArray(pool.events)) pool.events = [];
      /* 允许重复标题；事件 id 生成带时间戳的唯一值（同一毫秒内用序号避让） */
      let evId = "e_custom_" + Date.now() + "_1";
      try{
        const base = "e_custom_" + Date.now();
        const used = {};
        const pools = Array.isArray(state.pools) ? state.pools : [];
        pools.forEach(pp=>{
          if(pp && Array.isArray(pp.events)) pp.events.forEach(ee=>{
            if(ee && ee.id) used[String(ee.id)] = true;
          });
        });
        let n = 1;
        while(used[base + "_" + n]) n++;
        evId = base + "_" + n;
      }catch(e){ console.warn('[fusheng]', e && e.message || e); }
      const rawWeight = val("gmEvWeight");
      const rawCooldown = val("gmEvCooldown");
      const onceEl = document.getElementById("gmEvOnce");
      const rawEvent = {
        id: evId,
        title: title,
        text: text,
        tags: val("gmEvTags"),
        weight: rawWeight === "" ? 1 : rawWeight,
        cooldown: rawCooldown === "" ? 0 : rawCooldown,
        once: !!(onceEl && onceEl.checked)
      };
      let eventObj = rawEvent;
      try{
        if(typeof RP_EVENTS.normalizeEvent === "function")
          eventObj = RP_EVENTS.normalizeEvent(rawEvent);
      }catch(e){ console.warn('[fusheng]', e && e.message || e); eventObj = rawEvent; }
      if(!eventObj || typeof eventObj !== "object") eventObj = rawEvent;
      eventObj.id = evId;
      pool.events.push(eventObj);
      try{ state = RP_EVENTS.save(scope, state) || state; }
      catch(e){ console.warn('[fusheng]', e && e.message || e); gmEventsPanelMsg("保存事件失败"); return; }
      ["gmEvTitle", "gmEvText", "gmEvTags"].forEach(id=>{
        const el = document.getElementById(id);
        if(el) el.value = "";
      });
      const wEl = document.getElementById("gmEvWeight"); if(wEl) wEl.value = "1";
      const cEl = document.getElementById("gmEvCooldown"); if(cEl) cEl.value = "0";
      if(onceEl) onceEl.checked = false;
      gmEventsPanelRefresh(runId, nm, card, scope);
      gmEventsPanelMsg("已添加事件《" + String(eventObj.title || title) + "》到池《"
        + String(pool.name || poolId) + "》");
      return;
    }
    if(act === "delete"){
      const poolId = String((typeof btn.getAttribute === "function") ? (btn.getAttribute("data-pool-id") || "") : "");
      const eventId = String((typeof btn.getAttribute === "function") ? (btn.getAttribute("data-event-id") || "") : "");
      if(!poolId || !eventId){ gmEventsPanelMsg("缺少事件定位信息"); return; }
      let state = gmEventsEnsureState(scope);
      if(!state){ gmEventsPanelMsg("读取事件状态失败"); return; }
      const pool = gmEventsPoolById(state, poolId);
      if(!pool || !Array.isArray(pool.events)){ gmEventsPanelMsg("找不到对应事件池"); return; }
      const idx = pool.events.findIndex(e=> e && String(e.id || "") === eventId);
      if(idx < 0){ gmEventsPanelMsg("找不到要删除的事件"); return; }
      const removed = pool.events[idx];
      /* 仅从池 events 移除；不修改 active/history 中对旧事件的引用，历史记录保持原样。 */
      pool.events.splice(idx, 1);
      try{ state = RP_EVENTS.save(scope, state) || state; }
      catch(e){ console.warn('[fusheng]', e && e.message || e); gmEventsPanelMsg("保存事件失败"); return; }
      gmEventsPanelRefresh(runId, nm, card, scope);
      gmEventsPanelMsg("已从池中删除事件《" + String((removed && removed.title) || eventId)
        + "》（仅移除池条目，历史与当前事件引用不变）");
      return;
    }
    let state = gmEventsEnsureState(scope);
    if(!state){ gmEventsPanelMsg("读取事件状态失败"); return; }
    if(act === "draw"){
      const draw = RP_EVENTS.drawEvent(state);
      if(!draw){
        gmEventsPanelMsg("当前没有可抽的候选事件（可能已用完、冷却中或事件池停用）");
        return;
      }
      const prev = (typeof RP_EVENTS.activeEvent === "function") ? RP_EVENTS.activeEvent(state) : null;
      const next = RP_EVENTS.lockEvent(state, draw);
      try{ RP_EVENTS.save(scope, next); }
      catch(e){ console.warn('[fusheng]', e && e.message || e); }
      gmEventsPanelRefresh(runId, nm, card, scope);
      if(prev && next && next.active && prev.key === next.active.key){
        gmEventsPanelMsg("已有当前事件《" + String(prev.title || "") + "》，本次抽签未覆盖；可先落地/受阻或过一轮");
      }else{
        const a = next && next.active;
        gmEventsPanelMsg("已抽签并锁定：《" + String((a && a.title) || (draw.event && draw.event.title) || "") + "》");
      }
      return;
    }
    if(act !== "landed" && act !== "blocked" && act !== "tick") return;
    let active = null;
    try{ active = (typeof RP_EVENTS.activeEvent === "function") ? RP_EVENTS.activeEvent(state) : (state && state.active) || null; }
    catch(e){ active = null; }
    if(!active){ gmEventsPanelMsg("当前没有抽中事件，无法操作"); return; }
    let next = null;
    try{
      if(act === "landed") next = RP_EVENTS.setLandStage(state, "已落地");
      else if(act === "blocked") next = RP_EVENTS.setLandStage(state, "受阻未落");
      else next = RP_EVENTS.tickTurn(state);
    }catch(e){ gmEventsPanelMsg("事件操作失败：" + String((e && e.message) || e || "未知错误")); return; }
    if(!next) return;
    try{ RP_EVENTS.save(scope, next); }
    catch(e){ console.warn('[fusheng]', e && e.message || e); }
    gmEventsPanelRefresh(runId, nm, card, scope);
    if(act === "tick") gmEventsPanelMsg("已过一轮（窗口-1，冷却-1；窗口归零的落地中事件自动转受阻未落）");
    else if(act === "landed") gmEventsPanelMsg("已标记落地：《" + String(active.title || "") + "》→ 已落地");
    else gmEventsPanelMsg("已标记受阻未落：《" + String(active.title || "") + "》");
  });
}
function gmDarkPoolItemHTML(it){
  const stages = (typeof RP_DARKLINES !== "undefined" && RP_DARKLINES
    && Array.isArray(RP_DARKLINES.STAGES)) ? RP_DARKLINES.STAGES : [];
  const curStage = String((it && it.stage) || (stages[0] || ""));
  const stageOpts = stages.map(s=>{
    const sv = String(s || "");
    return `<option value="${esc(sv)}"${sv === curStage ? " selected" : ""}>${esc(sv)}</option>`;
  }).join("");
  return `<div class="card dark-item" data-dark-item="${esc(it.name || "")}">`
    + `<div class="name">${esc(it.name || "")} <span class="meta">${esc(it.stage || "")}</span></div>`
    + `<div class="kvline"><b>线头</b>：${esc(it.thread || "（未填）")}</div>`
    + `<div class="kvline"><b>引爆</b>：${esc(it.trigger || "（未填）")}</div>`
    + `<div class="kvline"><b>表象</b>：${esc(it.surface || "")}</div>`
    + `<details class="dark-truth"><summary>真相 · 仅 GM 可见</summary>`
    + `<div class="kvline">${esc(it.truth || "")}</div></details>`
    + `<div class="btnrow" style="margin-top:6px">`
    + `<button class="btn ghost" type="button" data-dark-act="advance" data-dark-name="${esc(it.name || "")}">推进一档</button>`
    + `<button class="btn ghost" type="button" data-dark-act="edit" data-dark-name="${esc(it.name || "")}">编辑</button>`
    + `<button class="btn ghost" type="button" data-dark-act="remove" data-dark-name="${esc(it.name || "")}">删除</button>`
    + `</div>`
    + `<div class="dark-edit" data-dark-edit-form="${esc(it.name || "")}" hidden>`
    + `<div class="field"><label>名称（≤6 字）</label>`
    + `<input type="text" maxlength="6" data-dark-field="name" value="${esc(it.name || "")}" autocomplete="off"></div>`
    + `<div class="field"><label>阶段</label>`
    + `<select data-dark-field="stage">${stageOpts}</select></div>`
    + `<div class="field"><label>表象 surface（玩家可见线索）</label>`
    + `<textarea rows="2" data-dark-field="surface">${esc(it.surface || "")}</textarea></div>`
    + `<div class="field"><label>线头 thread（可选）</label>`
    + `<input type="text" data-dark-field="thread" value="${esc(it.thread || "")}" autocomplete="off"></div>`
    + `<div class="field"><label>引爆 trigger（可选）</label>`
    + `<input type="text" data-dark-field="trigger" value="${esc(it.trigger || "")}" autocomplete="off"></div>`
    + `<div class="field"><label>真相 truth（仅 GM 可见）</label>`
    + `<textarea rows="2" data-dark-field="truth">${esc(it.truth || "")}</textarea></div>`
    + `<div class="btnrow" style="margin-top:6px">`
    + `<button class="btn" type="button" data-dark-act="save" data-dark-name="${esc(it.name || "")}">保存修改</button>`
    + `<button class="btn ghost" type="button" data-dark-act="cancel" data-dark-name="${esc(it.name || "")}">取消</button>`
    + `</div></div></div>`;
}
function gmDarkListHTML(state){
  if(typeof RP_DARKLINES === "undefined" || !RP_DARKLINES)
    return `<div class="empty">暗线模块未加载</div>`;
  let items = [];
  try{
    items = (typeof RP_DARKLINES.activeItems === "function")
      ? (RP_DARKLINES.activeItems(state) || [])
      : ((state && Array.isArray(state.items)) ? state.items : []);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); items = []; }
  if(!items.length)
    return `<div class="empty">还没有在册暗线<br><span style="font-size:calc(12px * var(--fs))">最多 3 条；truth 仅在 GM 侧展示，不直接向玩家说出真相。</span></div>`;
  return items.map(gmDarkPoolItemHTML).join("");
}
function gmDarklinesPanelMsg(msg){
  const el = document.getElementById("darkMsg");
  if(el) el.textContent = msg || "";
}
function gmDarklinesErrText(code){
  if(code === "max-items") return "最多只能有 3 条在册暗线，请先删除一条";
  if(code === "missing-name") return "请填写暗线名称（≤6 字）";
  if(code === "missing-truth") return "请填写真相（仅 GM 可见）";
  if(code === "missing-surface") return "请填写表象 surface（玩家可见线索）";
  if(code === "duplicate") return "已存在同名暗线，请换一个名称";
  return "添加失败：" + String(code || "未知错误");
}
function gmDarklinesUpdateErrText(code){
  if(code === "duplicate") return "已存在同名暗线，请换一个名称";
  if(code === "not-found") return "找不到原暗线（可能已被删除），请刷新后重试";
  if(code === "missing-name") return "请填写暗线名称（≤6 字）";
  if(code === "missing-truth") return "请填写真相（仅 GM 可见）";
  if(code === "missing-surface") return "请填写表象 surface（玩家可见线索）";
  if(code === "invalid-stage") return "阶段不在允许范围（潜伏/留痕/裂缝/临界）";
  return "编辑失败：" + String(code || "未知错误");
}
function gmDarklinesValidateText(code){
  if(code === "name") return "请填写暗线名称（≤6 字），超长请缩短";
  if(code === "stage") return "阶段不在允许范围（潜伏/留痕/裂缝/临界）";
  if(code === "truth") return "请填写真相（仅 GM 可见）";
  if(code === "surface") return "请填写表象 surface（玩家可见线索）";
  return "编辑失败：" + String(code || "未知错误");
}
function gmDarklinesPanelRefresh(runId, nm, card, scope){
  if(typeof RP_DARKLINES === "undefined" || !RP_DARKLINES) return null;
  const sc = scope || darklinesScopeFor(card, runId, nm);
  let state = null;
  try{ state = RP_DARKLINES.load(sc); }
  catch(e){ console.warn('[fusheng]', e && e.message || e); }
  let n = 0;
  try{ n = (typeof RP_DARKLINES.activeItems === "function") ? ((RP_DARKLINES.activeItems(state) || []).length) : 0; }
  catch(e){ console.warn('[fusheng]', e && e.message || e); }
  const metaEl = document.getElementById("darkMeta");
  if(metaEl) metaEl.textContent = "在册暗线 " + n + " / " + (RP_DARKLINES.MAX_ITEMS || 3) + " 条 · 按聊本地保存";
  const listEl = document.getElementById("darkList");
  if(listEl) listEl.innerHTML = gmDarkListHTML(state);
  const sumEl = document.getElementById("darkSummary");
  if(sumEl){
    let sum = "";
    try{ sum = (typeof RP_DARKLINES.summary === "function") ? String(RP_DARKLINES.summary(state, {includeTruth: true}) || "") : ""; }
    catch(e){ console.warn('[fusheng]', e && e.message || e); }
    sumEl.textContent = sum || "（暂无在册暗线）";
  }
  const guideEl = document.getElementById("darkGuide");
  if(guideEl){
    let guide = "";
    try{
      guide = (typeof RP_DARKLINES.buildReceiptGuide === "function")
        ? String(RP_DARKLINES.buildReceiptGuide(RP_DARKLINES.STAGES || []) || "") : "";
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    guideEl.textContent = guide;
  }
  return state;
}
function gmDarklinesPanelBind(runId, nm, card){
  if(typeof RP_DARKLINES === "undefined" || !RP_DARKLINES) return;
  const scope = darklinesScopeFor(card, runId, nm);
  gmDarklinesPanelRefresh(runId, nm, card, scope);
  const addBtn = document.getElementById("darkAdd");
  if(addBtn && addBtn.addEventListener){
    addBtn.addEventListener("click", ()=>{
      if(typeof RP_DARKLINES === "undefined" || !RP_DARKLINES){ gmDarklinesPanelMsg("暗线模块未加载"); return; }
      const val = id => { const el = document.getElementById(id); return el ? String(el.value || "").trim() : ""; };
      const name = val("darkName"), surface = val("darkSurface");
      const thread = val("darkThread"), trigger = val("darkTrigger"), truth = val("darkTruth");
      let state = null;
      try{ state = RP_DARKLINES.load(scope); }
      catch(e){ gmDarklinesPanelMsg("读取暗线状态失败"); return; }
      let res = null;
      try{ res = RP_DARKLINES.addItem(state, {name: name, surface: surface, thread: thread, trigger: trigger, truth: truth}); }
      catch(e){ gmDarklinesPanelMsg("添加失败：" + String((e && e.message) || e || "未知错误")); return; }
      if(!res || res.error){ gmDarklinesPanelMsg(gmDarklinesErrText(res && res.error)); return; }
      const next = res.state || state;
      try{ RP_DARKLINES.save(scope, next); }
      catch(e){ console.warn('[fusheng]', e && e.message || e); }
      ["darkName", "darkSurface", "darkThread", "darkTrigger", "darkTruth"].forEach(id=>{
        const el = document.getElementById(id);
        if(el) el.value = "";
      });
      gmDarklinesPanelRefresh(runId, nm, card, scope);
      gmDarklinesPanelMsg("已添加暗线《" + String((res.added && res.added.name) || name) + "》");
    });
  }
  const listEl = document.getElementById("darkList");
  if(listEl && listEl.addEventListener){
    listEl.addEventListener("click", (ev)=>{
      const target = ev && ev.target;
      const btn = (target && typeof target.closest === "function")
        ? target.closest("[data-dark-act]") : null;
      if(!btn) return;
      if(typeof RP_DARKLINES === "undefined" || !RP_DARKLINES) return;
      const act = String((typeof btn.getAttribute === "function") ? (btn.getAttribute("data-dark-act") || "") : "");
      const itemName = String((typeof btn.getAttribute === "function") ? (btn.getAttribute("data-dark-name") || "") : "");
      if(!itemName) return;
      const cardEl = (typeof btn.closest === "function") ? btn.closest(".dark-item") : null;
      const fieldEl = key => (cardEl && typeof cardEl.querySelector === "function")
        ? cardEl.querySelector('[data-dark-field="' + key + '"]') : null;
      const fieldVal = key => { const el = fieldEl(key); return el ? String(el.value || "").trim() : ""; };
      if(act === "edit" || act === "cancel"){
        const form = (cardEl && typeof cardEl.querySelector === "function")
          ? cardEl.querySelector("[data-dark-edit-form]") : null;
        if(form) form.hidden = (act === "edit") ? !form.hidden : true;
        if(act === "edit") gmDarklinesPanelMsg("正在编辑暗线《" + itemName + "》");
        else gmDarklinesPanelMsg("已取消编辑");
        return;
      }
      if(act === "save"){
        let state = null;
        try{ state = RP_DARKLINES.load(scope); }
        catch(e){ gmDarklinesPanelMsg("读取暗线状态失败"); return; }
        const newName = fieldVal("name");
        if(!newName){ gmDarklinesPanelMsg("请填写暗线名称（≤6 字）"); return; }
        const nameMax = (Number(RP_DARKLINES.NAME_MAX) > 0) ? Number(RP_DARKLINES.NAME_MAX) : 6;
        const nameLen = (typeof Array.from === "function")
          ? Array.from(newName).length : newName.split("").length;
        if(nameLen > nameMax){
          gmDarklinesPanelMsg("暗线名称最多 " + String(nameMax) + " 字，请缩短后再保存");
          return;
        }
        const patch = {
          name: newName,
          stage: fieldVal("stage"),
          surface: fieldVal("surface"),
          thread: fieldVal("thread"),
          trigger: fieldVal("trigger"),
          truth: fieldVal("truth")
        };
        let check = null;
        try{
          if(typeof RP_DARKLINES.validateItem === "function")
            check = RP_DARKLINES.validateItem(patch);
        }catch(e){ console.warn('[fusheng]', e && e.message || e); check = null; }
        if(check && check.ok === false && Array.isArray(check.errors) && check.errors.length){
          gmDarklinesPanelMsg(gmDarklinesValidateText(check.errors[0]));
          return;
        }
        let res = null;
        try{ res = RP_DARKLINES.updateItem(state, itemName, patch); }
        catch(e){ gmDarklinesPanelMsg("编辑失败：" + String((e && e.message) || e || "未知错误")); return; }
        if(!res || res.error){
          gmDarklinesPanelMsg(gmDarklinesUpdateErrText(res && res.error));
          return;
        }
        const next = res.state || state;
        try{ RP_DARKLINES.save(scope, next); }
        catch(e){ console.warn('[fusheng]', e && e.message || e); }
        gmDarklinesPanelRefresh(runId, nm, card, scope);
        gmDarklinesPanelMsg("已更新暗线《" + String((res.item && res.item.name) || newName) + "》");
        return;
      }
      if(act !== "advance" && act !== "remove") return;
      let state = null;
      try{ state = RP_DARKLINES.load(scope); }
      catch(e){ gmDarklinesPanelMsg("读取暗线状态失败"); return; }
      let res = null;
      try{
        if(act === "advance") res = RP_DARKLINES.advanceStage(state, itemName);
        else res = RP_DARKLINES.removeItem(state, itemName);
      }catch(e){ gmDarklinesPanelMsg("暗线操作失败：" + String((e && e.message) || e || "未知错误")); return; }
      if(!res || res.error){
        if(res && res.error === "max-stage") gmDarklinesPanelMsg("《" + itemName + "》已到临界，无法继续推进");
        else gmDarklinesPanelMsg("暗线操作失败：" + String((res && res.error) || "未知错误"));
        return;
      }
      const next = res.state || state;
      try{ RP_DARKLINES.save(scope, next); }
      catch(e){ console.warn('[fusheng]', e && e.message || e); }
      gmDarklinesPanelRefresh(runId, nm, card, scope);
      if(act === "advance"){
        const newStage = (res.item && res.item.stage) || "";
        gmDarklinesPanelMsg("已推进《" + itemName + "》→ " + String(newStage || "下一档"));
      }else{
        gmDarklinesPanelMsg("已删除暗线《" + itemName + "》");
      }
    });
  }
}
window.openCardArchive = (runId, nm)=>{
  const card = fullCardOf(runId, nm);
  __backAction = ()=>archiveBack();
  try{ document.body.classList.remove("chatmode","immersive"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  titleEl.textContent = (nm || "角色") + " · 卡片档案";
  subEl.textContent = "导入卡与自创卡自带的全部资料";
  if(!card){
    view.innerHTML = `<button class="back" onclick="archiveBack()">${icon("back")} 返回</button>
<div class="empty">找不到这张卡<br><span style="font-size:calc(12px * var(--fs))">它可能已被删除。</span></div>`;
    window.scrollTo(0,0);
    return;
  }
  const f = card.fields || {};
  let h = `<button class="back" onclick="archiveBack()">${icon("back")} 返回</button>`
    + `<div class="btnrow"><button class="btn ghost" onclick="openBgmPanel()">🎵 背景音乐</button></div>`;

  /* 1. 设定正文: 复用 RP_PROMPT.renderFields + LAYERS(与落地页「档案」同一套渲染器) */
  const groups = [["identity","身份"],["core","内核"],["speech","说话方式"],["appearance","外貌与举止"],["background","背景"]];
  const arch = groups.map(g=>{
    const txt = RP_PROMPT.renderFields(card, RP_PROMPT.LAYERS[g[0]]);
    return txt ? `<h2 class="sec">${g[1]}</h2><div class="card">`
      + txt.split("\n").map(l=>`<div class="kvline">${esc(l)}</div>`).join("") + `</div>` : "";
  }).join("");
  h += arch ? `<h2 class="sec">角色字段</h2>` + arch.replace(/<h2 class="sec">[^<]*<\/h2>/g, "")
           : `<div class="empty">这张卡没有填角色字段<br><span style="font-size:calc(12px * var(--fs))">去卡片编辑器补上，prompt 立刻就能用。</span>
<br><button class="btn" style="margin-top:10px" onclick="editCard('${jq(runId === "imported" ? "imported" : "custom")}','${jq(card.id || "")}')">去编辑器</button></div>`;

  /* 1b. 2026-12-17 酒馆卡自带世界书结构化解析(只读卡数据, 不调模型) */
  const ts = (card.tavernStructure && typeof card.tavernStructure === "object") ? card.tavernStructure : null;
  const tsP = ts && Array.isArray(ts.profiles) ? ts.profiles : [];
  const tsR = ts && Array.isArray(ts.relations) ? ts.relations : [];
  if(tsP.length || tsR.length || (ts && ts.tone)){
    h += `<h2 class="sec">世界书结构化 · 卡自带${tsP.length ? " · " + tsP.length + " 人" : ""}</h2>`;
    if(ts && ts.tone) h += `<div class="card"><div class="kvline"><b>故事基调</b>：${esc(ts.tone)}</div></div>`;
    if(tsP.length){
      h += tsP.map(p=>{
        const meta = [p.gender, p.age].filter(Boolean).join(" · ");
        return `<div class="card"><div class="name" style="font-size:calc(14px * var(--fs))">${esc(p.name)}${meta ? ` <span class="meta">${esc(meta)}</span>` : ""}</div>`
          + (p.basic ? `<div class="kvline">${esc(p.basic)}</div>` : "")
          + (p.status ? `<div class="kvline" style="opacity:.75">当前：${esc(p.status)}</div>` : "")
          + (p.presence ? `<div class="kvline" style="opacity:.65">出场：${esc(p.presence)}</div>` : "")
          + `</div>`;
      }).join("");
    }
    if(tsR.length){
      h += `<h2 class="sec">人物关系 · 卡自带</h2><div class="card">` + tsR.map(x=>`<div class="kvline">${esc(x)}</div>`).join("") + `</div>`;
    }
  }

  /* 1c. 2026-12-17 酒馆卡变量仓：当前 stat_data（好感/亲密度/怀疑度等） */
  try{
    if(typeof RP_VARS !== "undefined" && RP_VARS && typeof RP_VARS.load === "function"){
      const vv = RP_VARS.load(RP_VARS.scopeKey(runId, nm));
      const vlines = RP_VARS.flatVars ? RP_VARS.flatVars(vv) : [];
      if(vlines.length){
        let an = null;
        try{ if(RP_VARS.analyze) an = RP_VARS.analyze(vv, card.worldbook || [], runId, (card.tavernStructure && card.tavernStructure.varSchema) || null); }catch(_e){}
        h += `<h2 class="sec">当前变量 · stat_data</h2><div class="card">`
          + vlines.map(x=>`<div class="kvline">${esc(x)}</div>`).join("")
          + (an && an.stages && an.stages.length
            ? `<div class="kvline" style="margin-top:8px"><b>阶段</b>：` + an.stages.map(x=>esc(x.path.split(".").pop()) + " " + esc(x.value) + " · " + esc(x.stage)).join("　") + `</div>` : "")
          + (an && an.route
            ? `<div class="kvline" style="margin-top:6px"><b>结局路线</b>：${esc(an.route.name)}${an.route.final ? "（终局判定）" : "（走向中）"} <span class="meta">${esc(an.route.reason)}</span></div>`
              + `<div class="hint" style="margin-top:4px">${esc(an.route.note)}</div>` : "")
          + `<div class="hint" style="margin-top:6px">来自卡世界书变量；随 <UpdateVariable> 更新，世界书按阈值切换阶段段落。</div></div>`;
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }

  /* 1d. 2026-12-17 剧情大纲 · 面：手动粘贴/推进，不调模型；只注入当前与下一节点 */
  let outlineInit = null, outlineRaw = "";
  try{
    if(typeof RP_OUTLINE !== "undefined" && RP_OUTLINE){
      outlineInit = RP_OUTLINE.load(outlineScopeFor(card, runId, nm));
      if(outlineInit && typeof RP_OUTLINE.serializeOutline === "function")
        outlineRaw = RP_OUTLINE.serializeOutline(outlineInit.beats);
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  h += `<h2 class="sec">剧情大纲 · 面</h2><div class="card" id="outlinePanel">`
    + `<div class="meta" id="outlineMeta">${esc(outlineMetaHTML(outlineInit))}</div>`
    + `<div id="outlineList">${outlineListHTML(outlineInit)}</div>`
    + `<div class="field" style="margin-top:8px"><label>粘贴 &lt;outline_widget&gt;…&lt;/outline_widget&gt; 或 Beat/Scene 文本</label>`
    + `<textarea id="outlineRaw" rows="5" placeholder="Beat: 时间|标题|类型|所属线|结果&#10;Scene: 场景…&#10;Subtext: …&#10;Think: …">${esc(outlineRaw)}</textarea></div>`
    + `<div class="btnrow" style="margin-top:8px">`
    + `<button class="btn" id="outlineApply" type="button">解析并应用</button>`
    + `<button class="btn ghost" id="outlineGen" type="button"` + (outlineGenAllowed(runId) ? "" : " disabled") + ` title="` + (outlineGenAllowed(runId) ? "读取最近聊天生成候选大纲；先填入文本框，点「解析并应用」才保存" : "仅导入卡/自创卡可生成；蒸馏 run 不生成面大纲") + `">AI 生成大纲</button>`
    + `<button class="btn ghost" id="outlineBack" type="button">回到上一节点</button>`
    + `<button class="btn ghost" id="outlineAdvance" type="button">推进节点</button>`
    + `<button class="btn ghost" id="outlineJudge" type="button" title="调用小助手模型判断最近正文是否已推进到下一节点；只认 推进/未推进">AI 判断推进</button>`
    + `</div><div class="hint" id="outlineMsg">仅注入当前节点与下一节点；蒸馏 run 不注入。AI 生成大纲仅导入卡/自创卡可用，候选先展示不保存。AI 判断推进需点按钮才会调用。</div></div>`;

  /* 1e. 2026-12-18 事件账本 · 刻度：手动捕获/了结/滚周期，不调模型 */
  let ledgerInit = null, ledgerTodayStr = "";
  try{
    if(typeof RP_LEDGER !== "undefined" && RP_LEDGER){
      ledgerTodayStr = ledgerToday();
      ledgerInit = RP_LEDGER.load(ledgerScopeFor(card, runId, nm));
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  h += `<h2 class="sec">事件账本 · 刻度</h2><div class="card" id="ledgerPanel">`
    + `<div class="meta" id="ledgerMeta">${esc(ledgerMetaHTML(ledgerInit, ledgerTodayStr))}</div>`
    + `<div id="ledgerList">` + ledgerListHTML(ledgerInit, ledgerTodayStr) + `</div>`
    + `<div class="field" style="margin-top:8px"><label>粘贴捕获行（事由|类型|牵扯|标签|现状）</label>`
    + `<textarea id="ledgerRaw" rows="4" placeholder="事由|类型|牵扯|标签|现状&#10;例：茶馆欠账|约定待办|阿茶|账目|三日内结清"></textarea></div>`
    + `<div class="btnrow" style="margin-top:8px">`
    + `<button class="btn" id="ledgerApply" type="button">解析并加入</button>`
    + `</div><div class="hint" id="ledgerMsg">仅进行中的条目注入 prompt；蒸馏 run 无事件时为空。</div></div>`;

  /* 1f. 2026-12-18 历法 · 轴：手动设日期锚/推进/解析历法与节日，不调模型 */
  let calendarInit = null;
  try{
    if(typeof RP_CALENDAR !== "undefined" && RP_CALENDAR){
      calendarInit = RP_CALENDAR.load(calendarScopeFor(card, runId, nm));
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  h += `<h2 class="sec">历法 · 轴</h2><div class="card" id="calendarPanel">`
    + `<div class="meta" id="calendarMeta">${esc(calendarMetaHTML(calendarInit))}</div>`
    + `<div class="meta" id="calendarAnchor">${esc(calendarAnchorText(calendarInit))}</div>`
    + `<div id="calendarUpcoming" style="margin-top:8px"></div>`
    + `<div class="field" style="margin-top:8px"><label>日期（YYYY-MM-DD）</label>`
    + `<input id="calendarDate" type="text" inputmode="numeric" placeholder="例：2025-12-30" autocomplete="off"></div>`
    + `<div class="btnrow" style="margin-top:8px">`
    + `<button class="btn" id="calendarSetAnchor" type="button">设置日期</button>`
    + `<button class="btn ghost" id="calendarPrev" type="button">日期 -1</button>`
    + `<button class="btn ghost" id="calendarNext" type="button">日期 +1</button>`
    + `</div>`
    + `<div class="field" style="margin-top:8px"><label>粘贴 &lt;era_widget&gt; 或 &lt;almanac_widget&gt;</label>`
    + `<textarea id="calendarRaw" rows="5" placeholder="&lt;era_widget&gt;&#10;Era: 大燕&#10;Style: classical&#10;Month: 正月|31&#10;&lt;/era_widget&gt;&#10;或 &lt;almanac_widget&gt;&#10;Item: 元旦|festival|1|1|0|1月1日|新年&#10;&lt;/almanac_widget&gt;"></textarea></div>`
    + `<div class="btnrow" style="margin-top:8px">`
    + `<button class="btn" id="calendarApply" type="button">解析并应用</button>`
    + `</div><div class="hint" id="calendarMsg">有日期锚时才注入 prompt（含当前日期与未来 7 天节日）；未设锚不注入。</div></div>`;

  /* 1g. 2026-12-18 写作规则：纯本地新增/编辑/启停/删除，不调模型；scope 与 prompt 同口径 */
  let rulesInit = null, rulesGlobalInit = null;
  try{
    if(typeof RP_RULES !== "undefined" && RP_RULES){
      rulesInit = RP_RULES.load(rulesScopeFor(card, runId, nm));
      rulesGlobalInit = RP_RULES.load("global");
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  h += `<h2 class="sec">写作规则</h2><div class="card" id="rulesPanel">`
    + `<div class="meta" id="rulesMeta">${esc(rulesMetaHTML(rulesInit, rulesGlobalInit))}</div>`
    + `<div class="rules-subhead">内置规则包</div>`
    + `<div class="hint">导入到当前 scope；已存在同名规则会自动跳过，不覆盖原规则。</div>`
    + `<div id="rulesPackList"></div>`
    + `<div id="rulesList"></div>`
    + `<div class="hint" id="rulesGlobalHint">当前 scope 没有可用规则时，prompt 会回落读取 global 规则（不合并）。</div>`
    + `<div id="rulesGlobalList"></div>`
    + `<div class="field" style="margin-top:8px"><label>新建规则 · 名称</label>`
    + `<input id="rulesNewName" type="text" maxlength="80" placeholder="例：克制短句" autocomplete="off"></div>`
    + `<div class="field"><label>类型</label><select id="rulesNewType">`
    + `<option value="style">文风（style，默认 prompt）</option>`
    + `<option value="restriction">限制（restriction，默认 chat）</option>`
    + `<option value="other">其他（other，默认 before）</option>`
    + `</select></div>`
    + `<div class="field"><label>内容</label><textarea id="rulesNewContent" rows="3" placeholder="写清具体写作要求…"></textarea></div>`
    + `<div class="field"><label>插入位置</label><select id="rulesNewPosition">`
    + `<option value="before">before（前置）</option>`
    + `<option value="prompt" selected>prompt（系统提示）</option>`
    + `<option value="chat">chat（对话末尾）</option>`
    + `</select></div>`
    + `<div class="field"><label>角色</label><select id="rulesNewRole">`
    + `<option value="system" selected>system</option>`
    + `<option value="user">user</option>`
    + `<option value="assistant">assistant</option>`
    + `</select></div>`
    + `<div class="field"><label>depth</label><input id="rulesNewDepth" type="number" min="0" max="999" step="1" value="0"></div>`
    + `<div class="field"><label><input id="rulesNewEnabled" type="checkbox" checked> 启用</label></div>`
    + `<div class="btnrow" style="margin-top:8px">`
    + `<button class="btn" id="rulesAdd" type="button">添加规则</button>`
    + `</div>`
    + `<div class="rules-subhead">资料方案</div>`
    + `<div class="hint">资料方案解析优先级：角色绑定 &gt; 默认方案 &gt; 总库规则（RP_RULES.resolveRules）；命中空方案（或全部规则停用）不回退总库。绑定键为当前角色键 runId::name，与 prompt 同一 characterKey；方案按当前 scope 保存。</div>`
    + `<div id="rulesPlansList"></div>`
    + `<div class="field" style="margin-top:8px"><label>新建方案 · 名称</label>`
    + `<input id="rulesPlanName" type="text" maxlength="80" placeholder="例：阿茶专用资料" autocomplete="off"></div>`
    + `<div class="field"><label>包含规则（当前 scope + global 汇总，按 id 去重）</label>`
    + `<div id="rulesPlanRules" class="rules-plan-rules"></div></div>`
    + `<div class="field"><label><input id="rulesPlanDefault" type="checkbox"> 设为默认方案</label></div>`
    + `<div class="btnrow" style="margin-top:8px">`
    + `<button class="btn" id="rulesPlanAdd" type="button">新建方案</button>`
    + `</div>`
    + `<div class="rules-subhead">快捷指令</div>`
    + `<div class="hint">快捷指令模式：关闭 / 临时一轮 / 常开。临时一轮（once）在下一轮生成开始后被消耗（pendingInstructionIds）；本面板只管理，不写聊天记录，也不改发送消费逻辑。</div>`
    + `<div id="rulesQuickList"></div>`
    + `<div class="field" style="margin-top:8px"><label>新增快捷指令 · 名称</label>`
    + `<input id="rulesQuickName" type="text" maxlength="80" placeholder="例：少写点心理描写" autocomplete="off"></div>`
    + `<div class="field"><label>内容</label><textarea id="rulesQuickContent" rows="2" placeholder="写清这一轮要追加的指令…"></textarea></div>`
    + `<div class="btnrow" style="margin-top:8px">`
    + `<button class="btn" id="rulesQuickAdd" type="button">添加快捷指令</button>`
    + `</div>`
    + `<div class="hint" id="rulesMsg">规则与方案纯本地保存；修改后即时写入当前 scope，prompt 立即生效。空名称或空内容不会保存。</div></div>`;

  /* 1h. 2026-12-18 写作自检：默认关闭；inline 内联输出 &lt;rp_check&gt; 并剥离记录，separate 独立调用小助手模型后把结论注入主 prompt */
  h += `<h2 class="sec">写作自检</h2><div class="card" id="selfcheckPanel">`
    + `<div class="meta" id="selfcheckMeta">当前模式：关闭（默认）</div>`
    + `<div class="field"><label>模式</label><select id="selfcheckMode">`
    + `<option value="off" selected>关闭（默认）</option>`
    + `<option value="inline">单 API 内联</option>`
    + `<option value="separate">独立调用（小助手模型）</option>`
    + `</select></div>`
    + `<div class="hint">内联模式会要求模型先闭合已有 thinking，再在正文前输出 &lt;rp_check&gt; 自检块；解析后会从消息中剥离并展示在下方（最近一次）与日志中。自检失败、未闭合或格式错误时不会裁切正文，正文原样保留。不要求新增内部推理。独立调用模式会在主请求前先用小助手模型完成自检，把解析出的结论/依据注入主 prompt 的高优先级自检段，不把 &lt;rp_check&gt; 原文发进主上下文；独立调用失败、空响应或无配置只记录最近一次错误，不阻断正文生成，也不改写历史消息。上一轮复盘默认关闭，仅独立调用（separate）模式生效：开启后在同一次独立调用中先输出 &lt;rp_previous_review&gt; 再输出 &lt;rp_check&gt;，复盘最多 3 条，不写聊天历史、不改正文，复盘失败不阻断自检与正文；可在下方最近一次记录中逐条勾选作为下一轮修复方向。</div>`
    + `<div class="field"><label><input type="checkbox" id="selfcheckReview"> 开启上一轮复盘（仅独立调用模式生效）</label></div>`
    + `<div class="field"><label><input type="checkbox" id="selfcheckReviewContentOnly"> 复盘只读 &lt;content&gt; 正文（默认关闭；仅复盘开启时可操作）</label></div>`
    + `<div class="field"><label><input type="checkbox" id="selfcheckStrong"> 开启强规范（仅独立调用模式生效；fail/restricted 项须给出可执行修正方向或在下一轮修复方向中显式体现）</label></div>`
    + `<div id="selfcheckList"></div>`
    + `<div class="btnrow" style="margin-top:8px">`
    + `<button class="btn" id="selfcheckSave" type="button">保存自检设置</button>`
    + `</div><div class="hint" id="selfcheckMsg"></div>`
    + `<div class="meta" style="margin-top:10px">最近一次解析</div>`
    + `<div id="selfcheckLast"></div></div>`;

  /* 1h-2. 2026-12-19 段评：默认关闭；开启后同次正文附带隐藏段评，解析剥离后按消息保存，不进正文/导出，不增加 API 调用 */
  h += pcommentsPanelHTML();

  /* 1h-3. 2026-12-19 成人票：模式/票序/提示词，仅成年人自愿；默认关闭，不写聊天历史 */
  h += adultPanelHTML();

  /* 1h-4. 2026-12-19 点 · 每日日程：8天点日程/天气/锁天/成人票标记，按聊本地保存 */
  h += pointsPanelHTML();
  /* 1h-5. 2026-12-20 结构化记忆槽：四槽位本地摘要；空槽不注入 prompt */
  h += memorySlotsPanelHTML();
  /* 1h-6. 2026-12-20 图像包/角色定妆：永不复用编号 + 固定外观一致性 */
  h += imagePackPanelHTML();
  /* 1h-7. 2026-12-20 本地提示词组件库：按聊天勾选，拼到 prompt；未选零变化 */
  h += componentsPanelHTML();
  /* 1h-8. 2026-12-20 舞台存档 schema：记忆槽/定妆/组件选择导出导入 */
  h += stageStatePanelHTML();

  /* 1i. 2026-12-18 事件线 · 线：粘贴 <line_widget> 解析/推进/固定/淡出，不调用 LLM */
  let linesInit = null;
  try{
    if(typeof RP_LINES !== "undefined" && RP_LINES){
      linesInit = RP_LINES.load(linesScopeFor(card, runId, nm));
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  h += `<h2 class="sec">事件线 · 线</h2><div class="card" id="linesPanel">`
    + `<div class="meta" id="linesMeta">${esc(linesMetaHTML(linesInit))}</div>`
    + `<div id="linesList">` + linesListHTML(linesInit) + `</div>`
    + `<div class="field" style="margin-top:8px"><label>粘贴 &lt;line_widget&gt;…&lt;/line_widget&gt; 文本</label>`
    + `<textarea id="linesRaw" rows="5" placeholder="&lt;line_widget&gt;&#10;Line: 雨夜来信|起线|第一章|player|false|false&#10;Desc: 主角收到一封信&#10;Next: 等主角拆信&#10;&lt;/line_widget&gt;"></textarea></div>`
    + `<div class="btnrow" style="margin-top:8px">`
    + `<button class="btn" id="linesApply" type="button">解析并应用</button>`
    + `<button class="btn ghost" id="linesRestore" type="button">回退上一版</button>`
    + `</div><div class="hint" id="linesMsg">进行中的事件线会注入 prompt（约 600 字摘要）；固定线标记为 pin；推进阶段仅在正文有证据时使用，淡出后不再注入。</div></div>`;

  /* 1j. 2026-12-18 间 · 局外聊天：只读讨论/查询/分析/建议，不写正文/设定/世界书/历史，不生成可应用卡片 */
  let spaceInit = null;
  try{
    if(typeof RP_SPACE !== "undefined" && RP_SPACE)
      spaceInit = RP_SPACE.load(spaceScopeFor(card, runId, nm));
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  h += `<h2 class="sec">间 · 局外聊天</h2><div class="card" id="spacePanel">`
    + `<div class="meta" id="spaceMeta">${esc(spaceMetaText(spaceInit))}</div>`
    + `<div class="hint">只读工作台（查询/回答）：讨论、查询、分析、建议不改写设定、不写主线事实；输入「生成/新建/草拟…角色卡」会改为生成候选卡草稿，先预览再确认，不自动保存、不改当前卡。对话记录按聊保存在本地，不写聊天历史/世界书。</div>`
    + `<div id="spaceList"></div>`
    + `<div class="field" style="margin-top:8px"><label>想讨论或查询什么？</label>`
    + `<textarea id="spaceInput" rows="3" placeholder="例：梳理当前世界书设定里的矛盾，或分析角色动机…；也可输入「生成一张新的角色卡草稿」"></textarea></div>`
    + `<div id="spaceDraft"></div>`
    + `<div class="btnrow" style="margin-top:8px">`
    + `<button class="btn" id="spaceSend" type="button" data-space-act="send">发送</button>`
    + `<button class="btn" id="spaceDraftApply" type="button" data-space-act="draft-apply" disabled>应用到新卡</button>`
    + `<button class="btn ghost" id="spaceDraftSave" type="button" data-space-act="draft-save" disabled>存为草稿卡</button>`
    + `<button class="btn ghost" id="spaceDraftDiscard" type="button" data-space-act="draft-discard" disabled>丢弃草稿</button>`
    + `<button class="btn ghost" id="spaceClear" type="button" data-space-act="clear">清空对话</button>`
    + `</div><div class="hint" id="spaceMsg">查询/回答保持只读；候选卡草稿只在预览中显示，确认后才会新建卡片或存为草稿卡，绝不改当前卡、主线或世界书；上下文只含当前卡设定与世界书摘要。</div></div>`;

  /* 1k. 2026-12-18 小剧场 · 棱：独立番外（if 线）短篇生成，按聊存本地，不写主线事实/历史/记忆/世界书/大纲/账本 */
  let theaterInit = null;
  try{
    if(typeof RP_THEATER !== "undefined" && RP_THEATER)
      theaterInit = RP_THEATER.load(theaterScopeFor(card, runId, nm));
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  h += `<h2 class="sec">小剧场 · 棱</h2><div class="card" id="theaterPanel">`
    + `<div class="meta" id="theaterMeta">${esc(theaterMetaText(theaterInit))}</div>`
    + `<div class="hint">独立番外（if 线）：不写主线、不当作主线事实，不写入主聊天记忆/聊天历史/世界书/大纲/账本；列表按聊保存在本地。</div>`
    + `<div id="theaterList"></div>`
    + `<div class="field" style="margin-top:8px"><label>想看什么小剧场？</label>`
    + `<textarea id="theaterInput" rows="3" placeholder="例：写一个雨夜重逢的 if 线番外，人物只保留性格不变…"></textarea></div>`
    + `<div class="field"><label>风格（可选，≤200字）</label>`
    + `<input id="theaterStyle" type="text" maxlength="200" placeholder="例：克制、湿润、短句，少量心理描写" autocomplete="off"></div>`
    + `<div class="field"><label>候选数</label>`
    + `<select id="theaterCandCount" data-theater-act="cand-count" autocomplete="off">`
    + `<option value="1" selected>1</option><option value="2">2</option><option value="3">3</option><option value="5">5（五幕一次生成）</option>`
    + `</select></div>`
    + `<div class="field theater-dir-block" id="theaterDirBlock" hidden><label>剧情方向（可选，最多选 1 个）</label>`
    + `<div class="theater-dir-chips" id="theaterDirChips">` + theaterDirChipsHTML("") + `</div>`
    + `<div class="btnrow" style="margin-top:6px"><button class="btn ghost" id="theaterDirNone" type="button" data-theater-dir="">不选方向</button></div>`
    + `<div class="field" style="margin-top:6px"><label>自定义方向（可选，≤120字）</label>`
    + `<input id="theaterDirCustom" type="text" maxlength="120" placeholder="例：雨夜重逢，克制一点" autocomplete="off"></div>`
    + `<div class="hint">方向只影响本次生成提示，不写入聊天历史；内置方向可点选/取消，最多 1 个。</div></div>`
    + `<div class="field"><label class="tface-opt"><input id="theaterFaceOpt" type="checkbox" data-theater-act="face-opt"> 交互面（实验）</label></div>`
    + `<div class="btnrow" style="margin-top:8px">`
    + `<button class="btn" id="theaterSend" type="button" data-theater-act="send">生成小剧场</button>`
    + `<button class="btn ghost" id="theaterReroll" type="button" data-theater-act="reroll" disabled>换一版</button>`
    + `<button class="btn ghost" id="theaterClear" type="button" data-theater-act="clear">清空小剧场</button>`
    + `</div><div id="theaterCandList"></div><div class="hint" id="theaterMsg">独立番外：只读当前卡设定/世界书摘要与最近正文作上下文；结果仅存本聊小剧场列表，不改现有剧情。</div></div>`;

  /* 1l. 2026-12-18 GM 调度台：RP_EVENTS 事件池/抽签/落地四档，本地保存，不写聊天历史、不调模型 */
  let gmEventInit = null;
  try{
    if(typeof RP_EVENTS !== "undefined" && RP_EVENTS)
      gmEventInit = gmEventsEnsureState(eventsScopeFor(card, runId, nm));
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  const gmEventPoolId0 = (gmEventInit && Array.isArray(gmEventInit.pools)
    && gmEventInit.pools[0]) ? String(gmEventInit.pools[0].id || "") : "";
  h += `<h2 class="sec">GM 调度台</h2><div class="card" id="gmEventPanel">`
    + `<div class="meta" id="gmEventMeta">事件池抽签与落地四档 · 按聊本地保存</div>`
    + `<div class="hint">事件池抽签后锁定当前事件；只有当前抽中事件才注入 prompt（含调度摘要与落地指引），不写聊天历史、不调模型。落地四档：无事件 / 落地中 / 已落地 / 受阻未落。</div>`
    + `<div id="gmPoolStats">${gmEventsPoolHTML(gmEventInit, gmEventPoolId0)}</div>`
    + `<div class="meta" style="margin-top:10px">事件编辑（增 / 删）</div>`
    + `<div class="hint">事件池可勾选启用/停用（停用池不参与抽签）、调整权重（0.1~100）；可从下面选择事件池并添加自定义事件。事件 ID 自动生成唯一值，允许同名事件（以 ID 区分）；删除仅从池中移除，不改写 active/history。</div>`
    + `<div class="field"><label>选择事件池</label>`
    + `<select id="gmEventPoolSelect">${gmEventsPoolSelectHTML(gmEventInit, gmEventPoolId0)}</select></div>`
    + `<div class="field"><label>标题</label>`
    + `<input id="gmEvTitle" type="text" maxlength="60" placeholder="例：雨夜来客" autocomplete="off"></div>`
    + `<div class="field"><label>正文 / 描述</label>`
    + `<textarea id="gmEvText" rows="2" placeholder="事件的种子描述…"></textarea></div>`
    + `<div class="field"><label>权重（0.1~100，默认 1）</label>`
    + `<input id="gmEvWeight" type="number" min="0.1" max="100" step="0.1" value="1"></div>`
    + `<div class="field"><label>冷却（轮，默认 0）</label>`
    + `<input id="gmEvCooldown" type="number" min="0" step="1" value="0"></div>`
    + `<div class="field"><label><input id="gmEvOnce" type="checkbox"> 一次性（once）</label></div>`
    + `<div class="field"><label>标签 tags（逗号分隔，可空）</label>`
    + `<input id="gmEvTags" type="text" placeholder="例：日常, 悬念" autocomplete="off"></div>`
    + `<div class="btnrow" style="margin-top:8px">`
    + `<button class="btn" id="gmEventAdd" type="button" data-gm-event-act="add">添加事件</button>`
    + `</div>`
    + `<div class="btnrow" style="margin-top:8px">`
    + `<button class="btn" id="gmDrawLock" type="button" data-gm-event-act="draw">抽签并锁定</button>`
    + `</div>`
    + `<div id="gmActive">${gmActiveEventHTML(gmEventInit && gmEventInit.active)}</div>`
    + `<div class="btnrow" style="margin-top:8px">`
    + `<button class="btn" id="gmEventLanded" type="button" data-gm-event-act="landed">落地中→已落地</button>`
    + `<button class="btn ghost" id="gmEventBlocked" type="button" data-gm-event-act="blocked">受阻未落</button>`
    + `<button class="btn ghost" id="gmEventTick" type="button" data-gm-event-act="tick">过一轮</button>`
    + `</div>`
    + `<div class="meta" style="margin-top:8px">调度摘要 schedulerSummary</div>`
    + `<div id="gmSchedulerSummary" class="gm-summary"></div>`
    + `<div class="hint" id="gmEventMsg"></div></div>`;

  /* 1m. 2026-12-18 暗线池：RP_DARKLINES 在册暗线/阶段推进/truth GM 侧，本地保存，不写聊天历史、不调模型 */
  let gmDarkInit = null;
  try{
    if(typeof RP_DARKLINES !== "undefined" && RP_DARKLINES)
      gmDarkInit = RP_DARKLINES.load(darklinesScopeFor(card, runId, nm));
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  h += `<h2 class="sec">暗线池</h2><div class="card" id="darkPanel">`
    + `<div class="meta" id="darkMeta">在册暗线 0 / 3 条 · 按聊本地保存</div>`
    + `<div class="hint">在册暗线最多 3 条，四档推进：潜伏 → 留痕 → 裂缝 → 临界；truth 仅 GM 可见，不得直接向玩家说出真相，按需留线头。不写聊天历史、不调模型。</div>`
    + `<div id="darkList">${gmDarkListHTML(gmDarkInit)}</div>`
    + `<div class="field" style="margin-top:8px"><label>名称（≤6 字）</label>`
    + `<input id="darkName" type="text" maxlength="6" placeholder="例：旧信" autocomplete="off"></div>`
    + `<div class="field"><label>表象 surface（玩家可见线索）</label>`
    + `<textarea id="darkSurface" rows="2" placeholder="玩家能观察到的表象…"></textarea></div>`
    + `<div class="field"><label>线头 thread（可选）</label>`
    + `<input id="darkThread" type="text" placeholder="埋线方式 / 线索…" autocomplete="off"></div>`
    + `<div class="field"><label>引爆 trigger（可选）</label>`
    + `<input id="darkTrigger" type="text" placeholder="触发条件…" autocomplete="off"></div>`
    + `<div class="field"><label>真相 truth（仅 GM 可见）</label>`
    + `<textarea id="darkTruth" rows="2" placeholder="只给 GM 参考的真相…"></textarea></div>`
    + `<div class="btnrow" style="margin-top:8px">`
    + `<button class="btn" id="darkAdd" type="button" data-dark-act="add">添加暗线</button>`
    + `</div>`
    + `<div class="meta" style="margin-top:8px">在册暗线摘要（含 truth · 仅 GM 可见）</div>`
    + `<div id="darkSummary" class="gm-summary"></div>`
    + `<div class="meta" style="margin-top:6px">每轮回执提示</div>`
    + `<div id="darkGuide" class="gm-summary"></div>`
    + `<div class="hint" id="darkMsg"></div></div>`;

  /* 2. 世界书: 卡自带条目(只读) + 本机自建条目(走现成的 loreEditor 渲染与编辑) */
  const wb = Array.isArray(card.worldbook) ? card.worldbook : [];
  /* v41 空态：两节都为 0 时合成一节「世界书」+ 去创建，不再连摆两个「· 0 条」空节 */
  const mine = getLore(runId, nm);
  if(!wb.length && !mine.length){
    h += `<h2 class="sec">世界书</h2>`
      + `<div class="empty">这张卡没有自带世界书，你也还没写条目<br><span style="font-size:calc(12px * var(--fs))">自建条目和卡片自带的世界书一起参与关键词触发。</span>`
      + `<br><button class="btn" style="margin-top:10px" onclick="loreEditor('${jq(runId)}')">${icon("plus")} 去创建世界书</button></div>`;
  } else {
    if(wb.length) h += `<h2 class="sec">世界书 · ${wb.length} 条（卡片自带）</h2>` + loreRowsHTML(wb);
    h += `<h2 class="sec">我写的世界书${mine.length ? " · " + mine.length + " 条" : ""}</h2>`;
    h += mine.length ? loreRowsHTML(mine)
      : `<div class="empty">还没写条目<br><span style="font-size:calc(12px * var(--fs))">自建条目和卡片自带的世界书一起参与关键词触发。</span></div>`;
    h += `<button class="btn ghost" style="margin-top:8px" onclick="loreEditor('${jq(runId)}')">打开世界书管理</button>`;
  }

  /* 3. 开场白: 复用 cardOpenings(与落地页同一份抽取逻辑) */
  const ops = cardOpenings(runId, nm);
  h += `<h2 class="sec">开场白 · ${ops.length} 个</h2>`;
  h += ops.length ? ops.map((g,i)=>{
    const txt = String((g && g.text) || "");
    const prev = txt.length > 90 ? txt.slice(0,90)+"…" : txt;
    return `<div class="card card--tap" onclick="chatWithOpening('${jq(runId)}','${jq(nm)}',${jq(i)})">`
      + `<div class="kv">${g && g.label ? esc(g.label) : "开场"+(["一","二","三","四","五","六","七","八"][i]||(i+1))}</div>`
      + `<div class="opn-text">${esc(prev)}</div><div class="opn-go">用这个开场开聊 ›</div></div>`;
  }).join("") : `<div class="empty">这张卡没有固定开场白<br><span style="font-size:calc(12px * var(--fs))">开聊后 AI 会根据人设现场生成。</span></div>`;
  h += `<div class="btnrow op5-entry-row" style="margin-top:8px"><button class="btn ghost op5-entry" type="button" data-op5-open="1">✨ 五幕开场</button></div>`;

  /* 4. ST 一等字段 */
  const st = [["scenario","场景设定"],["systemPrompt","系统提示词"],
              ["postHistoryInstructions","历史后指令"],["creatorNotes","作者注"],
              ["depthPrompt","深度提示"],["creator","作者"]];
  const stRows = st.filter(x=>String((card[x[0]]||"")).trim())
    .map(x=>`<div class="kvline"><b>${x[1]}</b>：${esc(String(card[x[0]]).slice(0,300))}</div>`).join("");
  h += `<h2 class="sec">卡面字段</h2>`;
  h += stRows ? `<div class="card">${stRows}</div>`
    : `<div class="empty">这张卡没有额外的卡面字段<br><span style="font-size:calc(12px * var(--fs))">都是可选的，去卡片编辑器补。</span></div>`;

  /* 5. 示例对话 */
  h += `<h2 class="sec">示例对话</h2>`;
  h += String(card.exampleDialogue||"").trim()
    ? `<div class="card md">${md(card.exampleDialogue)}</div>`
    : `<div class="empty">没有示例对话<br><span style="font-size:calc(12px * var(--fs))">补几条 few-shot，角色口吻会稳很多。</span></div>`;

  /* 6. 标签 */
  const tags = cardTags(card);
  h += `<h2 class="sec">标签</h2>`;
  h += tags.length ? `<div class="tagrow">`+tags.map(t=>`<span class="tagchip">${esc(t)}</span>`).join("")+`</div>`
    : `<div class="empty">暂无标签</div>`;

  /* 7. AI 补完标注: 告诉用户哪些字段是模型补的, 不是原卡自带 */
  const af = card.aiFilled && typeof card.aiFilled === "object" ? card.aiFilled : {};
  const afKeys = Object.keys(af).filter(k=>af[k]);
  h += `<h2 class="sec">AI 补完</h2>`;
  h += afKeys.length
    ? `<div class="card"><div class="hint" style="margin:0 0 6px">这些字段是 AI 基于卡片原文推断补上的，原卡没有，请自行核对：</div>`
      + afKeys.map(k=>`<div class="kvline">${esc(RP_PROMPT.LABELS[k]||k)} <span class="dim">${esc(k)}</span> <span class="badge">AI 补完</span></div>`).join("")
      + `</div>`
    : `<div class="empty">这张卡没有任何 AI 补完字段<br><span style="font-size:calc(12px * var(--fs))">导入时可点「AI 补完缺失层」，补完的内容会在这里列出。</span></div>`;

  /* 8. 蒸馏产物缺席清单: 逐条解释为什么没有 + 怎么补 —— 这是聚合页存在的意义 */
  const missProd = ARC_PROD.filter(x=>!((tsP.length && x[0].indexOf("人物档案") === 0) || (tsR.length && x[0].indexOf("静态人物关系") === 0)));
  h += `<h2 class="sec">蒸馏产物 · 导入卡天然没有</h2>`
    + `<div class="card"><div class="hint" style="margin:0 0 8px">下面这些是蒸馏管线产物，导入卡不带。列出来是为了说明"为什么这里看不到"，不是占位。</div>`
    + missProd.map(x=>`<div class="kvline"><b>${x[0]}</b>：${esc(x[1])}</div>`).join("")
    + `</div>`;

  h += `<div style="height:76px"></div>`;
  view.innerHTML = h;
  openings5BindEntry(runId, nm, card);
  outlinePanelBind(runId, nm, card);
  ledgerPanelBind(runId, nm, card);
  calendarPanelBind(runId, nm, card);
  rulesPanelBind(runId, nm, card);
  selfcheckPanelBind();
  pcommentsPanelBind();
  adultPanelBind(card);
  pointsPanelBind(runId, nm, card);
  memorySlotsPanelBind(runId, nm);
  imagePackPanelBind(runId, nm);
  componentsPanelBind(runId, nm);
  stageStatePanelBind(runId, nm);
  linesPanelBind(runId, nm, card);
  spacePanelBind(runId, nm, card);
  theaterPanelBind(runId, nm, card);
  gmEventsPanelBind(runId, nm, card);
  gmDarklinesPanelBind(runId, nm, card);
window.scrollTo(0,0);
};

/* ============ 角色卡「五幕开场」生成工作室（RP_OPENINGS5：一次五篇 + 方向 + 独立校验 + 单篇细化 + 采用入本地开场列表） ============ */
const OPENINGS5_CFG_KEY = "nd_rp_openings5_cfg_v1";
function openings5Store(){
  try{
    if(typeof localStorage !== "undefined" && localStorage) return localStorage;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return null;
}
function openings5NormDir(v){
  const s = String(v == null ? "" : v).trim().slice(0, 120);
  if(!s) return "";
  try{
    if(typeof RP_OPENINGS5 !== "undefined" && RP_OPENINGS5 &&
       Array.isArray(RP_OPENINGS5.DIRECTIONS)){
      for(let i = 0; i < RP_OPENINGS5.DIRECTIONS.length; i++){
        const d = RP_OPENINGS5.DIRECTIONS[i];
        if(d && (String(d.id) === s || String(d.label) === s))
          return String(d.label) === s ? String(d.id) : s;
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return s;
}
function openings5DirIsBuiltin(v){
  const s = String(v == null ? "" : v);
  if(!s) return false;
  try{
    if(typeof RP_OPENINGS5 !== "undefined" && RP_OPENINGS5 &&
       Array.isArray(RP_OPENINGS5.DIRECTIONS)){
      for(let i = 0; i < RP_OPENINGS5.DIRECTIONS.length; i++){
        const d = RP_OPENINGS5.DIRECTIONS[i];
        if(d && (String(d.id) === s || String(d.label) === s)) return true;
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return false;
}
function openings5NormWbSource(v){
  const s = String(v == null ? "" : v).trim();
  if(s === "run" || s === "both" || s === "none") return s;
  return "card";
}
const OPENINGS5_WB_HINT = "来源：卡片世界书＝仅卡片；当前 run / 剧本世界书＝仅当前世界（无则回退卡片）；两者合并＝卡片优先去重；不注入世界书＝只用角色字段；世界书最多 12 条、总长≤3000字。";
function openings5CfgLoad(){
  let direction = "";
  let custom = "";
  let wbSource = "card";
  try{
    const ls = openings5Store();
    const raw = (ls && typeof ls.getItem === "function") ? ls.getItem(OPENINGS5_CFG_KEY) : null;
    if(raw){
      const parsed = JSON.parse(raw);
      if(parsed && typeof parsed === "object" && !Array.isArray(parsed)){
        if(typeof parsed.direction === "string")
          direction = parsed.direction.trim().slice(0, 120);
        if(typeof parsed.custom === "string")
          custom = parsed.custom.trim().slice(0, 120);
        wbSource = openings5NormWbSource(parsed.wbSource);
      }
    }
  }catch(e){ direction = ""; custom = ""; wbSource = "card"; }
  return {direction: openings5NormDir(direction), custom: custom, wbSource: openings5NormWbSource(wbSource)};
}
function openings5CfgSave(cfg){
  const prev = openings5CfgLoad();
  const hasDir = !!(cfg && typeof cfg === "object" && Object.prototype.hasOwnProperty.call(cfg, "direction"));
  const hasCustom = !!(cfg && typeof cfg === "object" && Object.prototype.hasOwnProperty.call(cfg, "custom"));
  const hasWbSource = !!(cfg && typeof cfg === "object" && Object.prototype.hasOwnProperty.call(cfg, "wbSource"));
  const direction = hasDir ? openings5NormDir(cfg.direction) : prev.direction;
  const custom = hasCustom
    ? String(cfg.custom == null ? "" : cfg.custom).trim().slice(0, 120)
    : prev.custom;
  const wbSource = hasWbSource ? openings5NormWbSource(cfg.wbSource) : prev.wbSource;
  try{
    const ls = openings5Store();
    if(ls && typeof ls.setItem === "function")
      ls.setItem(OPENINGS5_CFG_KEY, JSON.stringify({direction: direction, custom: custom, wbSource: wbSource}));
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return {direction: direction, custom: custom, wbSource: wbSource};
}
function openings5WbEntry(e, allowDesc){
  if(!e || typeof e !== "object") return null;
  const t = String(e.title || e.name || e.comment || "").trim();
  const content = String(e.content || e.rules || e.text
    || (allowDesc ? (e.desc || e.description || "") : "") || "").trim();
  if(!t && !content) return null;
  return {title: t, content: content};
}
function openings5WbEntryArray(v){
  if(Array.isArray(v)) return v;
  if(v && typeof v === "object"){
    if(Array.isArray(v.worldbook)) return v.worldbook;
    if(v.worldbook && typeof v.worldbook === "object" && Array.isArray(v.worldbook.items))
      return v.worldbook.items;
    if(Array.isArray(v.items)) return v.items;
  }
  return null;
}
function openings5RunWorldbook(opts, card){
  const o = (opts && typeof opts === "object" && !Array.isArray(opts)) ? opts : {};
  const c = (card && typeof card === "object") ? card : {};
  try{
    const direct = openings5WbEntryArray(o.run);
    if(direct) return direct;
  }catch(e){}
  const runId = String(o.runId == null ? "" : o.runId);
  const name = String(o.name == null ? (c.name || "") : o.name);
  let data = null;
  try{
    if(typeof window !== "undefined" && window && window.__DATA__) data = window.__DATA__;
    else if(typeof __DATA__ !== "undefined" && __DATA__) data = __DATA__;
    else if(typeof globalThis !== "undefined" && globalThis && globalThis.__DATA__) data = globalThis.__DATA__;
  }catch(e){ data = null; }
  const runs = (data && data.runs && typeof data.runs === "object") ? data.runs : null;
  try{
    if(runId && runs && Object.prototype.hasOwnProperty.call(runs, runId)){
      const run = runs[runId];
      if(run && typeof run === "object"){
        const rwb = openings5WbEntryArray(run);
        if(rwb) return rwb;
        return [];
      }
    }
  }catch(e){}
  try{
    if(c && c.worldRunId && runs && runs[c.worldRunId]){
      const wr = openings5WbEntryArray(runs[c.worldRunId]);
      if(wr) return wr;
    }
  }catch(e){}
  try{
    if(runId && typeof RP !== "undefined" && RP && typeof RP.synthRunFor === "function"){
      const syn = RP.synthRunFor(runId, name);
      const sw = openings5WbEntryArray(syn);
      if(sw) return sw;
    }
  }catch(e){}
  try{
    if(runId.indexOf("distill_") === 0 && typeof DISTILL_PACKAGE !== "undefined" && DISTILL_PACKAGE &&
       typeof DISTILL_PACKAGE.getData === "function"){
      const raw = DISTILL_PACKAGE.getData(runId.slice(8), "worldbook");
      const pkgWb = openings5WbEntryArray(raw);
      if(pkgWb) return pkgWb;
    }
  }catch(e){}
  return null;
}
function openings5MergeWorldbook(cardList, runList){
  const out = [];
  const seen = {};
  const addList = (list, allowDesc)=>{
    if(!Array.isArray(list)) return;
    for(let i = 0; i < list.length; i++){
      const ent = openings5WbEntry(list[i], allowDesc);
      if(!ent) continue;
      const key = ent.title + "\u0001" + ent.content;
      if(Object.prototype.hasOwnProperty.call(seen, key)) continue;
      seen[key] = true;
      out.push(list[i]);
    }
  };
  addList(cardList, false);
  addList(runList, true);
  return out;
}
function openings5Context(card, opts){
  const c = (card && typeof card === "object") ? card : {};
  const o = (opts && typeof opts === "object" && !Array.isArray(opts)) ? opts : {};
  const source = openings5NormWbSource(o.wbSource);
  const lines = [];
  try{
    const name = String(c.name || "").trim();
    if(name) lines.push("角色：" + name);
    const fields = (c.fields && typeof c.fields === "object") ? c.fields : {};
    const keys = Object.keys(fields);
    for(let i = 0; i < keys.length; i++){
      const k = keys[i];
      const v = fields[k];
      let val = "";
      if(typeof v === "string") val = v.trim();
      else if(Array.isArray(v)){
        const arr = [];
        for(let j = 0; j < v.length; j++){
          if(typeof v[j] === "string" && v[j].trim()) arr.push(v[j].trim());
        }
        val = arr.join("；");
      }
      if(val) lines.push(k + "：" + val);
    }
    const cardWb = Array.isArray(c.worldbook) ? c.worldbook : [];
    if(source === "card"){
      for(let wi = 0; wi < cardWb.length && wi < 12; wi++){
        const e = cardWb[wi];
        if(!e || typeof e !== "object") continue;
        const t = String(e.title || e.name || e.comment || "").trim();
        const content = String(e.content || e.rules || e.text || "").trim();
        if(!t && !content) continue;
        lines.push("世界书·" + (t || "条目") + "：" + content);
      }
    }else if(source !== "none"){
      let entries = [];
      if(source === "run"){
        const runWb = openings5RunWorldbook(o, c);
        entries = (runWb !== null && runWb !== undefined) ? runWb : cardWb;
      }else{
        const runWb = openings5RunWorldbook(o, c);
        entries = openings5MergeWorldbook(cardWb, Array.isArray(runWb) ? runWb : []);
      }
      let added = 0;
      for(let wi = 0; wi < entries.length && added < 12; wi++){
        const e = entries[wi];
        if(!e || typeof e !== "object") continue;
        const t = String(e.title || e.name || e.comment || "").trim();
        const content = String(e.content || e.rules || e.text || e.desc || e.description || "").trim();
        if(!t && !content) continue;
        lines.push("世界书·" + (t || "条目") + "：" + content);
        added++;
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  const txt = lines.join("\n");
  return txt.length > 3000 ? (txt.slice(0, 2999) + "…") : txt;
}
function openings5WbSources(){
  let list = [];
  try{
    if(typeof RP_OPENINGS5 !== "undefined" && RP_OPENINGS5 &&
       Array.isArray(RP_OPENINGS5.WB_SOURCES))
      list = RP_OPENINGS5.WB_SOURCES;
  }catch(e){ list = []; }
  if(!list.length){
    list = [
      {id: "card", label: "卡片世界书", hint: "仅使用角色卡自带世界书（默认）"},
      {id: "run", label: "当前 run / 剧本世界书", hint: "仅使用当前 run 或剧本世界书（取不到时回退卡片）"},
      {id: "both", label: "两者合并", hint: "卡片世界书与 run 世界书合并去重，卡片优先"},
      {id: "none", label: "不注入世界书", hint: "不向五幕开场上下文注入世界书"}
    ];
  }
  return list;
}
function openings5WbOptionsHTML(current){
  const cur = openings5NormWbSource(current);
  const list = openings5WbSources();
  return list.map(d=>{
    const id = openings5NormWbSource(d && d.id);
    const label = String((d && d.label) || id);
    return '<option value="' + esc(id) + '"' + (id === cur ? ' selected' : '') + '>' + esc(label) + '</option>';
  }).join("");
}
function openings5DirChipsHTML(current){
  let list = [];
  try{
    if(typeof RP_OPENINGS5 !== "undefined" && RP_OPENINGS5 &&
       Array.isArray(RP_OPENINGS5.DIRECTIONS))
      list = RP_OPENINGS5.DIRECTIONS;
  }catch(e){ list = []; }
  const cur = String(current == null ? "" : current);
  return list.map(d=>{
    const id = String((d && d.id) || "");
    const label = String((d && d.label) || "");
    const on = !!cur && (cur === id || cur === label);
    const cls = on ? "btn ghost op5-dir-chip on" : "btn ghost op5-dir-chip";
    const pressed = on ? "true" : "false";
    return `<button type="button" class="${esc(cls)}" data-op5-dir="${esc(id)}" aria-pressed="${esc(pressed)}">${esc(label)}</button>`;
  }).join("");
}
function openings5DecoratePcomments(el, cards){
  if(!el || typeof el.querySelectorAll !== "function" || !Array.isArray(cards)) return;
  let nodes = [];
  try{ nodes = el.querySelectorAll("[data-op5-pc-idx]"); }catch(e){ nodes = []; }
  for(let i = 0; i < nodes.length; i++){
    const node = nodes[i];
    if(!node || typeof node.getAttribute !== "function") continue;
    const idx = parseInt(String(node.getAttribute("data-op5-pc-idx") || ""), 10);
    if(!isFinite(idx)) continue;
    let hit = null;
    for(let j = 0; j < cards.length; j++){
      const c = cards[j];
      if(c && Number(c.idx) === idx){ hit = c; break; }
    }
    if(hit && hit.pcomments && Array.isArray(hit.pcomments.items) && hit.pcomments.items.length)
      decorateScenePcommentsEl(node, hit.text, hit.pcomments);
  }
}
function openings5DecorateLocalPcomments(el, state){
  if(!el || typeof el.querySelectorAll !== "function") return;
  let list = [];
  try{
    if(typeof RP_OPENINGS5 !== "undefined" && RP_OPENINGS5 &&
       typeof RP_OPENINGS5.normalizeState === "function"){
      const st = RP_OPENINGS5.normalizeState(state);
      list = (st && Array.isArray(st.items)) ? st.items : [];
    }else if(state && Array.isArray(state.items)){
      list = state.items;
    }
  }catch(e){ list = []; }
  let nodes = [];
  try{ nodes = el.querySelectorAll("[data-op5-pc-id]"); }catch(e){ nodes = []; }
  for(let i = 0; i < nodes.length; i++){
    const node = nodes[i];
    if(!node || typeof node.getAttribute !== "function") continue;
    const id = String(node.getAttribute("data-op5-pc-id") || "");
    if(!id) continue;
    let hit = null;
    for(let j = 0; j < list.length; j++){
      if(list[j] && String(list[j].id) === id){ hit = list[j]; break; }
    }
    if(hit && hit.pcomments && Array.isArray(hit.pcomments.items) && hit.pcomments.items.length)
      decorateScenePcommentsEl(node, hit.text, hit.pcomments);
  }
}
function openings5CandsHTML(cards, opts){
  const list = Array.isArray(cards) ? cards : [];
  const o = (opts && typeof opts === "object") ? opts : {};
  const busyIdx = Number(o.busyIdx || 0);
  const notes = (o.notes && typeof o.notes === "object") ? o.notes : {};
  const editingIdx = Number(o.editingIdx || 0);
  const editingDraft = String(o.editingDraft == null ? "" : o.editingDraft);
  if(!list.length) return "";
  let out = `<div class="meta">五幕候选：共 ${esc(String(list.length))} 篇 · 合格项才可「采用」，未采用不会保存</div>`;
  out += list.map(c=>{
    const idx = Number(c && c.idx);
    const valid = !!(c && c.valid === true);
    const text = String((c && c.text) || "");
    const title = String((c && c.title) || "");
    const error = String((c && c.error) || "未通过校验");
    const badge = valid ? "" : `<div class="hint warn op5-invalid">第 ${esc(String(idx))} 篇校验未通过：${esc(error)}</div>`;
    const editing = valid && editingIdx === idx;
    const bodyHTML = editing
      ? `<textarea class="op5-edit-text" data-op5-edit-text="${esc(String(idx))}" maxlength="4000" rows="6">${esc(editingDraft)}</textarea>`
        + `<div class="btnrow" style="margin-top:6px">`
        + `<button class="btn" type="button" data-op5-act="edit-save" data-op5-idx="${esc(String(idx))}">保存修改</button>`
        + `<button class="btn ghost" type="button" data-op5-act="edit-cancel" data-op5-idx="${esc(String(idx))}">取消</button>`
        + `</div>`
      : `<div class="kvline op5-text" data-op5-pc-idx="${esc(String(idx))}">${esc(text)}</div>`;
    const adoptBtn = valid
      ? `<button class="btn" type="button" data-op5-act="adopt" data-op5-idx="${esc(String(idx))}">采用</button>`
        + `<button class="btn ghost" type="button" data-op5-act="adopt-chat" data-op5-idx="${esc(String(idx))}">采用并开聊</button>`
      : `<button class="btn ghost" type="button" disabled>不可采用</button>`;
    const editBtn = valid && !editing
      ? `<button class="btn ghost" type="button" data-op5-act="edit" data-op5-idx="${esc(String(idx))}">编辑</button>`
      : "";
    const note = String(notes[idx] || "");
    const busy = busyIdx === idx;
    const busyLabel = busy ? "细化中…" : "细化这篇";
    const refineBox = text.trim()
      ? `<div class="op5-refine">`
        + `<div class="field"><label>细化要求（可选，只改第 ${esc(String(idx))} 篇，保留核心事件/关系/视角/格式）</label>`
        + `<input type="text" class="op5-refine-input" data-op5-note="${esc(String(idx))}" maxlength="300" value="${esc(note)}" placeholder="例：更克制一点，不添加新的事件" autocomplete="off"></div>`
        + `<div class="btnrow" style="margin-top:6px">`
        + `<button class="btn ghost" type="button" data-op5-act="refine-go" data-op5-idx="${esc(String(idx))}"${busy ? ' disabled' : ''}>${esc(busyLabel)}</button>`
        + `</div></div>`
      : "";
    return `<details class="card op5-card" open>`
      + `<summary class="op5-sum">第 ${esc(String(idx))} 篇 · ${esc(title || "未命名")}${valid ? "" : ' · <span class="op5-bad">校验未通过</span>'}</summary>`
      + badge
      + bodyHTML
      + `<div class="btnrow" style="margin-top:6px">`
      + adoptBtn
      + editBtn
      + `</div>`
      + refineBox
      + `</details>`;
  }).join("");
  return out;
}
function openings5LocalHTML(state){
  let st = null;
  try{ st = (typeof RP_OPENINGS5 !== "undefined" && RP_OPENINGS5) ? RP_OPENINGS5.normalizeState(state) : null; }
  catch(e){ st = null; }
  const list = (st && Array.isArray(st.items)) ? st.items : [];
  if(!list.length)
    return `<div class="empty">还没有本地自创开场<br><span style="font-size:calc(12px * var(--fs))">在上方生成五幕并「采用」后会出现在这里，也会进入卡片开场列表/开场选择器。</span></div>`;
  return list.map(it=>{
    const title = String((it && it.title) || "未命名开场");
    const label = String((it && it.label) || "自创开场");
    const text = String((it && it.text) || "");
    const prev = text.length > 70 ? text.slice(0, 70) + "…" : text;
    return `<div class="card op5-local-item">`
      + `<div class="name">${esc(title)} <span class="meta">${esc(label)}</span></div>`
      + `<div class="meta" data-op5-pc-id="${esc(String(it && it.id != null ? it.id : ""))}">${esc(prev)}</div>`
      + `<div class="btnrow" style="margin-top:6px">`
      + `<button class="btn ghost" type="button" data-op5-act="delete" data-op5-id="${esc(String(it && it.id != null ? it.id : ""))}">删除</button>`
      + `</div></div>`;
  }).join("");
}
function openings5BindEntry(runId, nm, card){
  try{
    const root = (typeof view !== "undefined" && view) ? view : null;
    if(!root || typeof root.querySelectorAll !== "function") return;
    const btns = root.querySelectorAll("[data-op5-open]");
    for(let i = 0; i < btns.length; i++){
      const b = btns[i];
      if(!b || b.__op5Bound) continue;
      b.__op5Bound = true;
      b.addEventListener("click", ()=>{ openOpenings5Studio(runId, nm, card); });
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function openings5ResolveCfg(){
  try{
    if(typeof theaterResolveCfg === "function"){
      const c = theaterResolveCfg();
      if(c) return c;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return null;
}
window.openOpenings5Studio = (runId, name, card)=>{
  if(typeof document === "undefined" || !document || !document.body){
    return;
  }
  if(typeof RP_OPENINGS5 === "undefined" || !RP_OPENINGS5){
    try{ if(typeof uiMessage === "function") uiMessage("五幕开场模块未加载", "请刷新页面后重试"); }catch(e){}
    return;
  }
  try{
    const old = document.getElementById("op5Modal");
    if(old && old.parentNode) old.parentNode.removeChild(old);
  }catch(e){}
  const scope = RP_OPENINGS5.scopeKey(runId, name);
  let cardObj = card;
  if(!cardObj){
    try{ cardObj = (typeof RP !== "undefined" && RP.findCard) ? RP.findCard(runId, name) : null; }
    catch(e){ cardObj = null; }
  }
  if(!cardObj) cardObj = {name: name || ""};
  const cfg0 = openings5CfgLoad();
  let direction = openings5NormDir(cfg0.direction);
  let custom = cfg0.custom || "";
  if(custom && !direction && openings5DirIsBuiltin(custom)) direction = openings5NormDir(custom);
  let fiveCards = [];
  let refineNotes = {};
  let genAt = "";
  let busy = false;
  let refiningIdx = 0;
  let editingIdx = 0;
  let editingDraft = "";
  const overlay = document.createElement("div");
  overlay.id = "op5Modal";
  overlay.className = "viewer op5-viewer";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", "五幕开场");
  overlay.innerHTML = `<div class="vbox op5-box">`
    + `<div class="vhead op5-head"><span>✨ 五幕开场 · ${esc(name)}</span>`
    + `<button type="button" class="op5-close" aria-label="关闭五幕开场">×</button></div>`
    + `<div class="hint">一次生成 5 个不同切入的开场白，每篇独立校验、坏篇不影响其余；采用后保存为本地自创开场，出现在角色卡开场列表/开场选择器里，不写聊天历史。</div>`
    + `<div class="field op5-dir-block"><label>方向（可选，点选或再点取消）</label>`
    + `<div class="op5-dir-chips" id="op5DirChips"></div>`
    + `<div class="btnrow" style="margin-top:6px"><button class="btn ghost" type="button" id="op5DirNone">不选方向</button></div>`
    + `<div class="field" style="margin-top:6px"><label>自定义方向（可选，≤120字）</label>`
    + `<input id="op5DirCustom" type="text" maxlength="120" value="${esc(custom)}" placeholder="例：雨夜重逢，克制一点" autocomplete="off"></div>`
    + `</div>`
    + `<div class="field"><label>补充要求（可选，≤400字）</label>`
    + `<input id="op5Extra" type="text" maxlength="400" placeholder="例：不要替玩家设定身份，保留状态栏" autocomplete="off"></div>`
    + `<div class="field"><label>世界书来源</label><select id="op5WbSource"></select>`
    + `<div class="hint">${esc(OPENINGS5_WB_HINT)}</div></div>`
    + `<div class="btnrow" style="margin-top:8px">`
    + `<button class="btn" type="button" id="op5Gen">生成五幕</button>`
    + `<button class="btn ghost" type="button" id="op5Close">关闭</button>`
    + `</div>`
    + `<div class="hint" id="op5Msg"></div>`
    + `<div id="op5CandList"></div>`
    + `<h2 class="sec">本地自创开场</h2>`
    + `<div id="op5LocalList"></div>`
    + `</div>`;
  document.body.appendChild(overlay);
  const genBtn = overlay.querySelector("#op5Gen");
  const closeBtn = overlay.querySelector("#op5Close");
  const closeX = overlay.querySelector(".op5-close");
  const dirChips = overlay.querySelector("#op5DirChips");
  const dirNone = overlay.querySelector("#op5DirNone");
  const dirCustom = overlay.querySelector("#op5DirCustom");
  const extraInput = overlay.querySelector("#op5Extra");
  const candEl = overlay.querySelector("#op5CandList");
  const localEl = overlay.querySelector("#op5LocalList");
  const msgEl = overlay.querySelector("#op5Msg");
  const op5Msg = (msg)=>{
    if(msgEl) msgEl.textContent = String(msg == null ? "" : msg);
  };
  const renderChips = ()=>{
    if(dirChips) dirChips.innerHTML = openings5DirChipsHTML(direction);
    if(dirNone) dirNone.disabled = !direction && !custom;
  };
  const renderFive = ()=>{
    if(candEl)
      candEl.innerHTML = openings5CandsHTML(fiveCards, {
        notes: refineNotes,
        busyIdx: busy ? refiningIdx : 0,
        editingIdx: editingIdx,
        editingDraft: editingDraft
      });
    if(candEl) openings5DecoratePcomments(candEl, fiveCards);
  };
  const refreshLocal = ()=>{
    let st = null;
    try{ st = RP_OPENINGS5.load(scope); }
    catch(e){ console.warn('[fusheng]', e && e.message || e); st = null; }
    if(localEl) localEl.innerHTML = openings5LocalHTML(st);
    if(localEl) openings5DecorateLocalPcomments(localEl, st);
  };
  const readEditValue = (idx)=>{
    try{
      if(candEl && typeof candEl.querySelector === "function"){
        const ta = candEl.querySelector('[data-op5-edit-text="' + String(idx) + '"]');
        if(ta && typeof ta.value === "string") return String(ta.value).slice(0, 4000);
      }
    }catch(e){}
    return String(editingDraft == null ? "" : editingDraft).slice(0, 4000);
  };
  const setCandidateText = (idx, value)=>{
    const nextText = String(value == null ? "" : value).slice(0, 4000);
    let updated = null;
    const nextCards = [];
    for(let ci = 0; ci < fiveCards.length; ci++){
      const c = fiveCards[ci];
      if(c && Number(c.idx) === Number(idx) && c.valid === true){
        const copy = {};
        for(const ck in c){
          if(Object.prototype.hasOwnProperty.call(c, ck)) copy[ck] = c[ck];
        }
        copy.text = nextText;
        nextCards.push(copy);
        updated = copy;
      }else{
        nextCards.push(c);
      }
    }
    if(updated) fiveCards = nextCards;
    return updated;
  };
  const applyEditDraft = (idx)=>{
    if(editingIdx !== idx) return true;
    const value = readEditValue(idx);
    if(!String(value).trim()) return false;
    if(!setCandidateText(idx, value)) return false;
    editingIdx = 0;
    editingDraft = "";
    return true;
  };
  const close = ()=>{
    try{
      if(overlay.parentNode) overlay.parentNode.removeChild(overlay);
      else if(typeof overlay.remove === "function") overlay.remove();
    }catch(e){}
    try{
      if(typeof document.removeEventListener === "function")
        document.removeEventListener("keydown", onKey);
    }catch(e){}
  };
  const onKey = (ev)=>{
    if(ev && ev.key === "Escape") close();
  };
  const wbSelect = overlay.querySelector("#op5WbSource");
  let wbSource = openings5NormWbSource(cfg0.wbSource);
  let ctxText = "";
  if(wbSelect) wbSelect.innerHTML = openings5WbOptionsHTML(cfg0.wbSource);
  if(closeBtn) closeBtn.addEventListener("click", close);
  if(closeX) closeX.addEventListener("click", close);
  overlay.addEventListener("click", (ev)=>{ if(ev && ev.target === overlay) close(); });
  try{
    if(typeof document.addEventListener === "function") document.addEventListener("keydown", onKey);
  }catch(e){}
  const applyDirection = (v)=>{
    direction = openings5NormDir(v);
    openings5CfgSave({direction: direction});
    renderChips();
  };
  if(dirChips){
    dirChips.addEventListener("click", (ev)=>{
      const target = ev && ev.target;
      const chip = (target && typeof target.closest === "function")
        ? target.closest("[data-op5-dir]") : null;
      if(!chip || typeof chip.getAttribute !== "function") return;
      const id = String(chip.getAttribute("data-op5-dir") || "");
      if(!id) return;
      const label = String(chip.textContent || "").trim();
      const same = !!direction && (direction === id || direction === label);
      custom = "";
      if(dirCustom) dirCustom.value = "";
      openings5CfgSave({direction: same ? "" : id, custom: ""});
      direction = openings5NormDir(same ? "" : id);
      renderChips();
    });
  }
  if(dirNone) dirNone.addEventListener("click", ()=>{
    direction = "";
    custom = "";
    if(dirCustom) dirCustom.value = "";
    openings5CfgSave({direction: "", custom: ""});
    renderChips();
  });
  if(dirCustom){
    dirCustom.addEventListener("input", ()=>{
      custom = String(dirCustom.value || "").trim().slice(0, 120);
      openings5CfgSave({custom: custom});
      if(custom){
        direction = "";
        openings5CfgSave({direction: ""});
      }
      renderChips();
    });
    dirCustom.addEventListener("change", ()=>{
      custom = String(dirCustom.value || "").trim().slice(0, 120);
      dirCustom.value = custom;
      openings5CfgSave({custom: custom});
    });
  }
  if(wbSelect){
    wbSelect.addEventListener("change", ()=>{
      wbSource = openings5NormWbSource(wbSelect.value);
      wbSelect.value = wbSource;
      openings5CfgSave({wbSource: wbSource});
    });
  }
  renderChips();
  refreshLocal();
  if(genBtn){
    genBtn.addEventListener("click", async ()=>{
      if(busy) return;
      if(typeof RP_NET === "undefined" || !RP_NET || typeof RP_NET.complete !== "function"){
        op5Msg("五幕开场生成失败：模型网络模块未加载");
        return;
      }
      const cfg = openings5ResolveCfg();
      if(!cfg || !cfg.base || !cfg.key || !cfg.model){
        try{ if(typeof llmNeedCfg === "function") llmNeedCfg("assist"); }catch(e){}
        op5Msg("还没设置小助手模型，请去设置补地址、Key 和模型");
        return;
      }
      const extra = extraInput ? String(extraInput.value || "").trim().slice(0, 400) : "";
      const dirValue = custom.trim() ? custom.trim() : direction;
      wbSource = openings5NormWbSource(wbSelect ? wbSelect.value : wbSource);
      if(wbSelect) wbSelect.value = wbSource;
      openings5CfgSave({wbSource: wbSource});
      ctxText = openings5Context(cardObj, {wbSource: wbSource, runId: runId, name: name});
      /* 墨提斯之镜（写作自检）separate：五幕开场生成前跑一次自检；inline 由 buildFiveMessages 内联注入。 */
      let op5Selfcheck = "";
      try{
        if(typeof RP !== "undefined" && RP && typeof RP.selfcheckSeparatePrepare === "function"){
          const scR = await RP.selfcheckSeparatePrepare(cardObj || null, [], extra || "五幕开场", {cfg: cfg}, runId, name);
          op5Selfcheck = (scR && scR.text) || "";
        }
      }catch(e){ console.warn('[fusheng]', e && e.message || e); }
      let msgs = null;
      try{
        msgs = RP_OPENINGS5.buildFiveMessages(cardObj, ctxText, {
          direction: dirValue,
          extra: extra,
          card: cardObj,
          runId: runId,
          name: name,
          wbSource: wbSource,
          selfcheckText: op5Selfcheck
        });
      }catch(e){ console.warn('[fusheng]', e && e.message || e); msgs = null; }
      if(!msgs || !msgs.length){ op5Msg("生成失败：无法构建五幕提示"); return; }
      busy = true;
      refiningIdx = 0;
      if(genBtn){ genBtn.disabled = true; genBtn.textContent = "生成中…"; }
      op5Msg("正在一次生成五幕…");
      try{
        const reply = await RP_NET.complete(cfg, msgs, 0.8, null, {maxTokens:3000});
        const cards = RP_OPENINGS5.parseFive(reply);
        fiveCards = cards;
        refineNotes = {};
        editingIdx = 0;
        editingDraft = "";
        genAt = new Date().toISOString();
        const okCount = RP_OPENINGS5.validFive(cards).length;
        renderFive();
        if(!okCount){
          let firstErr = "模型返回为空";
          for(let fi = 0; fi < cards.length; fi++){
            const cardItem = cards[fi];
            if(cardItem && !cardItem.valid && cardItem.error){ firstErr = cardItem.error; break; }
          }
          op5Msg("五幕开场生成失败：" + firstErr);
          return;
        }
        op5Msg("已生成 " + okCount + "/5 篇合格开场：点「采用」保存该篇，或「细化这篇」单独细化；未采用不会保存");
      }catch(e){
        op5Msg("五幕开场生成失败：" + ((e && e.message) || e || "未知错误"));
      }finally{
        busy = false;
        refiningIdx = 0;
        if(genBtn){ genBtn.disabled = false; genBtn.textContent = "生成五幕"; }
        renderFive();
      }
    });
  }
  if(candEl){
    candEl.addEventListener("click", (ev)=>{
      try{
        const target = ev && ev.target;
        const editBtn = (target && typeof target.closest === "function")
          ? target.closest('[data-op5-act="edit"], [data-op5-act="edit-save"], [data-op5-act="edit-cancel"]') : null;
        if(!editBtn || typeof editBtn.getAttribute !== "function") return;
        if(busy) return;
        const act = String(editBtn.getAttribute("data-op5-act") || "");
        const idx = parseInt(String(editBtn.getAttribute("data-op5-idx") || ""), 10);
        if(!idx) return;
        if(act === "edit"){
          let targetCard = null;
          for(let ei = 0; ei < fiveCards.length; ei++){
            const c = fiveCards[ei];
            if(c && Number(c.idx) === idx){ targetCard = c; break; }
          }
          if(!targetCard || targetCard.valid !== true || !String(targetCard.text || "").trim()){
            op5Msg("无法编辑：该篇未通过校验或候选已失效");
            return;
          }
          editingIdx = idx;
          editingDraft = String(targetCard.text || "").slice(0, 4000);
          renderFive();
          try{
            const ta = (candEl && typeof candEl.querySelector === "function")
              ? candEl.querySelector('[data-op5-edit-text="' + String(idx) + '"]') : null;
            if(ta && typeof ta.focus === "function") ta.focus();
          }catch(e){}
          op5Msg("正在编辑第 " + idx + " 篇：保存后只改当前候选，采用时才写入本地开场");
          return;
        }
        if(act === "edit-save"){
          if(editingIdx !== idx) return;
          if(!applyEditDraft(idx)){ op5Msg("保存修改失败：正文不能为空"); return; }
          renderFive();
          op5Msg("已保存修改（仅当前候选，尚未写入本地开场；点「采用」或「采用并开聊」才会保存）");
          return;
        }
        if(act === "edit-cancel"){
          editingIdx = 0;
          editingDraft = "";
          renderFive();
          op5Msg("已取消修改");
        }
      }catch(e){
        console.warn('[fusheng]', e && e.message || e);
        op5Msg("编辑失败：" + ((e && e.message) || e || "未知错误"));
      }
    });
    candEl.addEventListener("click", async (ev)=>{
      const target = ev && ev.target;
      const adoptChatBtn = (target && typeof target.closest === "function")
        ? target.closest('[data-op5-act="adopt-chat"]') : null;
      if(!adoptChatBtn || typeof adoptChatBtn.getAttribute !== "function") return;
      if(busy) return;
      const idx = parseInt(String(adoptChatBtn.getAttribute("data-op5-idx") || ""), 10);
      try{
        const wasEditing = editingIdx === idx;
        if(!applyEditDraft(idx)){
          op5Msg("采用并开聊失败：正文不能为空，请先保存或取消修改");
          return;
        }
        if(wasEditing) renderFive();
        let picked = null;
        try{
          const okList = RP_OPENINGS5.validFive(fiveCards);
          for(let i = 0; i < okList.length; i++){
            const c = okList[i];
            if(c && Number(c.idx) === idx && c.valid === true && String(c.text || "").trim()){
              picked = c;
              break;
            }
          }
        }catch(e){ console.warn('[fusheng]', e && e.message || e); picked = null; }
        if(!picked || !String(picked.text || "").trim()){
          op5Msg("采用并开聊失败：该篇未通过校验或候选已失效，请重新生成");
          return;
        }
        const savedText = String(picked.text || "").trim();
        try{
          const at = genAt || new Date().toISOString();
          const next = RP_OPENINGS5.addItem(RP_OPENINGS5.load(scope), {
            title: picked.title || "",
            label: picked.title || "自创开场",
            text: savedText,
            at: at,
            pcomments: picked.pcomments || null
          });
          RP_OPENINGS5.save(scope, next);
          if(typeof theaterReplyDispatch === "function") theaterReplyDispatch(savedText, {
            speaker: name || (cardObj && cardObj.name) || "角色",
            source: "openings5-adopt-chat",
            card: cardObj || null
          });
        }catch(e){
          op5Msg("采用并开聊失败：" + ((e && e.message) || e || "未知错误"));
          return;
        }
        refreshLocal();
        op5Msg("已采用并保存为本地自创开场，正在打开聊天…");
        try{
          if(typeof DETAIL !== "undefined" && DETAIL &&
             String(DETAIL.runId) === String(runId) && String(DETAIL.name) === String(name) &&
             typeof renderDetail === "function"){
            renderDetail();
          }
        }catch(e){ console.warn('[fusheng]', e && e.message || e); }
        let openIdx = -1;
        try{
          if(typeof cardOpenings === "function"){
            const list = cardOpenings(runId, name);
            for(let oi = 0; oi < list.length; oi++){
              const it = list[oi];
              const itText = (it && typeof it === "object")
                ? String(it.text == null ? "" : it.text).trim()
                : String(it == null ? "" : it).trim();
              if(itText === savedText){ openIdx = oi; break; }
            }
          }
        }catch(e){
          console.warn('[fusheng]', e && e.message || e);
          openIdx = -1;
        }
        if(openIdx < 0){
          op5Msg("已保存，请从开场列表打开");
          return;
        }
        close();
        try{
          if(typeof chatWithOpening === "function"){
            await chatWithOpening(runId, name, openIdx);
          }else{
            try{ if(typeof uiMessage === "function") uiMessage("已保存", "无法自动打开聊天，请从开场列表打开。"); }catch(e){}
          }
        }catch(e){
          console.warn('[fusheng]', e && e.message || e);
          try{ if(typeof uiMessage === "function") uiMessage("已保存", "自动打开聊天失败，请从开场列表打开。"); }catch(e2){}
        }
      }catch(e){
        console.warn('[fusheng]', e && e.message || e);
        op5Msg("采用并开聊失败：" + ((e && e.message) || e || "未知错误"));
      }
    });
    candEl.addEventListener("click", async (ev)=>{
      const target = ev && ev.target;
      const adoptBtn = (target && typeof target.closest === "function")
        ? target.closest('[data-op5-act="adopt"]') : null;
      if(!adoptBtn) return;
      if(busy) return;
      if(typeof adoptBtn.getAttribute !== "function") return;
      const idx = parseInt(String(adoptBtn.getAttribute("data-op5-idx") || ""), 10);
      if(editingIdx === idx){
        if(!applyEditDraft(idx)){
          op5Msg("采用失败：正文不能为空，请先保存或取消修改");
          return;
        }
        renderFive();
      }
      let picked = null;
      try{
        const okList = RP_OPENINGS5.validFive(fiveCards);
        for(let i = 0; i < okList.length; i++){
          const c = okList[i];
          if(c && Number(c.idx) === idx && c.valid === true && String(c.text || "").trim()){
            picked = c;
            break;
          }
        }
      }catch(e){ console.warn('[fusheng]', e && e.message || e); picked = null; }
      if(!picked || !String(picked.text || "").trim()){
        op5Msg("采用失败：该篇未通过校验或候选已失效，请重新生成");
        return;
      }
      try{
        const at = genAt || new Date().toISOString();
        const next = RP_OPENINGS5.addItem(RP_OPENINGS5.load(scope), {
          title: picked.title || "",
          label: picked.title || "自创开场",
          text: String(picked.text || "").trim(),
          at: at,
          pcomments: picked.pcomments || null
        });
        RP_OPENINGS5.save(scope, next);
        if(typeof theaterReplyDispatch === "function") theaterReplyDispatch(String(picked.text || "").trim(), {
          speaker: name || (cardObj && cardObj.name) || "角色",
          source: "openings5-adopt",
          card: cardObj || null
        });
      }catch(e){
        op5Msg("采用失败：" + ((e && e.message) || e || "未知错误"));
        return;
      }
      refreshLocal();
      try{
        if(typeof DETAIL !== "undefined" && DETAIL &&
           String(DETAIL.runId) === String(runId) && String(DETAIL.name) === String(name) &&
           typeof renderDetail === "function"){
          renderDetail();
        }
      }catch(e){ console.warn('[fusheng]', e && e.message || e); }
      op5Msg("已采用并保存为本地自创开场（出现在卡片开场列表/开场选择器里）");
    });
    candEl.addEventListener("click", async (ev)=>{
      const target = ev && ev.target;
      const refineBtn = (target && typeof target.closest === "function")
        ? target.closest('[data-op5-act="refine-go"]') : null;
      if(!refineBtn) return;
      if(busy) return;
      if(typeof RP_OPENINGS5 === "undefined" || !RP_OPENINGS5 ||
         typeof RP_OPENINGS5.buildRefineMessages !== "function" ||
         typeof RP_OPENINGS5.parseRefined !== "function" ||
         typeof RP_OPENINGS5.refineCandidate !== "function") return;
      if(typeof refineBtn.getAttribute !== "function") return;
      const idx = parseInt(String(refineBtn.getAttribute("data-op5-idx") || ""), 10);
      if(editingIdx === idx){
        if(!applyEditDraft(idx)){
          op5Msg("细化失败：正文不能为空，请先保存或取消修改");
          return;
        }
        renderFive();
      }
      let targetCard = null;
      for(let i = 0; i < fiveCards.length; i++){
        const c = fiveCards[i];
        if(c && Number(c.idx) === idx && String(c.text || "").trim()){
          targetCard = c;
          break;
        }
      }
      if(!targetCard){
        op5Msg("细化失败：该篇没有可细化的正文");
        return;
      }
      const note = String(refineNotes[idx] || "").trim();
      let refineMsgs = null;
      try{ refineMsgs = RP_OPENINGS5.buildRefineMessages(targetCard.text, note); }
      catch(e){ console.warn('[fusheng]', e && e.message || e); refineMsgs = null; }
      if(!refineMsgs || !refineMsgs.length){
        op5Msg("细化失败：该篇没有可细化的正文");
        return;
      }
      if(typeof RP_NET === "undefined" || !RP_NET || typeof RP_NET.complete !== "function"){
        op5Msg("细化失败：模型网络模块未加载");
        return;
      }
      const cfg = openings5ResolveCfg();
      if(!cfg || !cfg.base || !cfg.key || !cfg.model){
        try{ if(typeof llmNeedCfg === "function") llmNeedCfg("assist"); }catch(e){}
        op5Msg("还没设置小助手模型，请去设置补地址、Key 和模型");
        return;
      }
      busy = true;
      refiningIdx = idx;
      if(genBtn){ genBtn.disabled = true; genBtn.textContent = "细化中…"; }
      renderFive();
      op5Msg("正在细化第 " + idx + " 篇…");
      try{
        const replyRefine = await RP_NET.complete(cfg, refineMsgs, 0.8, null, {maxTokens:1500});
        const cleaned = RP_OPENINGS5.parseRefined(replyRefine);
        fiveCards = RP_OPENINGS5.refineCandidate(fiveCards, idx, cleaned);
        delete refineNotes[idx];
        renderFive();
        op5Msg("已细化第 " + idx + " 篇（未自动保存，点「采用」保存）");
      }catch(e){
        op5Msg("细化失败：" + ((e && e.message) || e || "未知错误"));
      }finally{
        busy = false;
        refiningIdx = 0;
        if(genBtn){ genBtn.disabled = false; genBtn.textContent = "生成五幕"; }
        renderFive();
      }
    });
    candEl.addEventListener("input", (ev)=>{
      const target = ev && ev.target;
      const editArea = (target && typeof target.closest === "function")
        ? target.closest("[data-op5-edit-text]") : null;
      if(editArea && typeof editArea.value === "string"){
        editingDraft = String(editArea.value).slice(0, 4000);
        return;
      }
      const noteInput = (target && typeof target.closest === "function")
        ? target.closest("[data-op5-note]") : null;
      if(!noteInput || typeof noteInput.getAttribute !== "function") return;
      const idx = parseInt(String(noteInput.getAttribute("data-op5-note") || ""), 10);
      if(!idx) return;
      refineNotes[idx] = String(noteInput.value || "");
    });
  }
  if(localEl){
    localEl.addEventListener("click", (ev)=>{
      const target = ev && ev.target;
      const delBtn = (target && typeof target.closest === "function")
        ? target.closest('[data-op5-act="delete"]') : null;
      if(!delBtn || typeof delBtn.getAttribute !== "function") return;
      const id = String(delBtn.getAttribute("data-op5-id") || "");
      if(!id) return;
      try{
        const next = RP_OPENINGS5.removeItem(RP_OPENINGS5.load(scope), id);
        RP_OPENINGS5.save(scope, next);
      }catch(e){ console.warn('[fusheng]', e && e.message || e); }
      refreshLocal();
      op5Msg("已删除本地自创开场");
    });
  }
  const firstBtn = overlay.querySelector("#op5Gen");
  if(firstBtn && typeof firstBtn.focus === "function"){
    try{ firstBtn.focus(); }catch(e){}
  }
};

/* 取卡片全量对象（RP.findCard 对导入/自创卡会裁剪字段，只读视图/导出用全量） */
function fullCardOf(runId, name){
try{
if(runId === "imported" && typeof RP_CARDIMPORT !== "undefined"){
const c = RP_CARDIMPORT.find(name); if(c) return c;
}
if(runId === "custom" && typeof RP_WRITER !== "undefined"){
const c = RP_WRITER.findCustom(name); if(c) return c;
}
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
return (typeof RP !== "undefined" && RP.findCard) ? RP.findCard(runId, name) : null;
}
/* P2 开源卡：只读设定视图（对照学习，不可编辑） */
window.viewCardSource = (runId, name)=>{
__backAction = ()=>charDetail(runId, name);
document.body.classList.remove("chatmode","immersive"); /* P2-1: 切页同时清 immersive, 不留残 */
const card = fullCardOf(runId, name);
titleEl.innerHTML = icon("books") + " 设定源码"; subEl.textContent = name + " · 只读";
if(!card){
view.innerHTML = `<button class="back" onclick="charDetail('${jq(runId)}','${jq(name)}')">${icon("back")} 返回</button><div class="empty">找不到这张卡</div>`;
return;
}
const f = card.fields || {};
const fkeys = Object.keys(f);
const wb = card.worldbook || [];
const line = (k, v)=>`<div class="kvline"><b>${esc(k)}</b>：${esc(String(v == null ? "" : v))}</div>`;
let h = `<button class="back" onclick="charDetail('${jq(runId)}','${jq(name)}')">${icon("back")} 返回</button>`
+ `<div class="hint" style="margin:2px 0 10px">开源卡：设定对所有人只读开放，可对照学习写卡思路，不可在此编辑。</div>`
+ `<div class="card"><div class="name" style="font-size:calc(14px * var(--fs))">基本信息</div>`
+ line("名字", card.name) + line("出处", card.novel || runId)
+ (card.creator ? line("作者", card.creator) : "")
+ (card.characterVersion ? line("版本", card.characterVersion) : "")
+ line("字段数", fkeys.length) + line("世界书", wb.length + " 条") + `</div>`;
const ops = cardOpenings(runId, name);
if(ops.length){
h += `<h2 class="sec">开场白 · ${ops.length}</h2><div class="card">`
+ ops.map((g, i)=>`<div class="kvline"><b>${esc(g.label || ("开场" + (["一","二","三","四","五","六","七","八"][i] || (i+1))))}</b>：${esc(g.text)}</div>`).join("") + `</div>`;
}
if(fkeys.length){
h += `<h2 class="sec">人设字段 · ${fkeys.length}</h2><div class="card">`
+ fkeys.map(k=>line(k, Array.isArray(f[k]) ? f[k].join(" / ") : f[k])).join("") + `</div>`;
}
if(wb.length){
h += `<h2 class="sec">世界书 · ${wb.length}</h2><div class="card">`
+ wb.slice(0, 20).map((w,wi)=>`<div class="kvline"><b>${esc(w.name || (Array.isArray(w.key) ? w.key[0] : w.key) || loreTitle(w, wi))}</b> <span class="kv">${esc(String(w.keys || w.keywords || "").toString().slice(0, 60))}</span></div>`).join("")
+ (wb.length > 20 ? `<div class="kv">…还有 ${wb.length - 20} 条</div>` : "") + `</div>`;
}
h += `<div class="btnrow" style="margin-top:12px"><button class="btn" onclick="copyCardJson('${jq(runId)}','${jq(name)}')">复制设定 JSON</button></div><div style="height:40px"></div>`;
view.innerHTML = h;
window.scrollTo(0, 0);
};
window.copyCardJson = (runId, name)=>{
const card = fullCardOf(runId, name);
if(!card) return;
const clean = {name: card.name, novel: card.novel, fields: card.fields || {},
greeting: card.greeting || "", altGreetings: card.altGreetings || [],
scenario: card.scenario || "", tags: (card.raw && card.raw.tags) || []};
copyText(JSON.stringify(clean, null, 2), "设定 JSON 已复制");
};
function detailBack(){
if(DETAIL.back === "picker") setNav("chat");
else if(typeof DETAIL.back === "function") DETAIL.back();
else if(CHAT.name) showChat();
else setNav("chat");
}
window.charTab = (t)=>{ DETAIL.tab = t; renderDetail(); };
window.detailOpenAlbum = ()=>{ openAlbum(DETAIL.runId, DETAIL.name, ()=>renderDetail()); };
function renderDetail(){
const __kp = __scrollKeepBegin("detail|" + DETAIL.runId + "|" + DETAIL.name);
const runId = DETAIL.runId, nm = DETAIL.name;
__backAction = ()=>detailBack();
document.body.classList.remove("chatmode","immersive"); /* P2-1: 切页同时清 immersive, 不留残 */
const card = RP.findCard(runId, nm) || {name:nm, fields:{}};
const run = ((window.__DATA__||{}).runs||{})[runId] || {};
titleEl.innerHTML = icon("user")+" "+esc(nm); subEl.textContent = run.novel || "";
const tabs = [["info","资料"],["memory","记忆"],["relation","关系档案"],["chat","最近聊天"],["arc","人物弧光"],["soul","灵魂包"]];
let body = "";
if(DETAIL.tab === "info"){
/* P0 卡片详情落地页：徽章/数据条/CTA/简介/规格/开场/玩法说明/标签/档案 */
body = cardLandingHTML(runId, nm, card, run) || `<div class="empty">还没有资料，多聊几句就会有了</div>`;
} else if(DETAIL.tab === "memory"){
const st = RP_MEM.get(runId, nm);
const n = (st && st.short && st.short.length) || 0;
/* P0-2: 铁律记忆框 (400 字常驻, 进 important 池最高优先级) */
const _dc = RP.findCard(runId, nm) || {};
const _iron = RP_MEM.getIronLaw(runId, nm, _dc.id || null);
/* Tier2 #11: 本聊摘要框 — 和铁律卡并列 */
const _chatsum = RP_MEM.getChatSummary(runId, nm);
/* Tier2 #15: 简洁回复开关 (Janitor "Snappier, more concise replies.") */
const _copt = getChatOpt(runId, nm);
body = `<div class="card"><div class="name" style="font-size:calc(14px * var(--fs))">铁律记忆 · 永远最先注入${RP_AIFILL.btn("ironlaw_box","对"+nm+"的铁律","3~5条硬性要求，一条一行，如：绝不在人前提起穿越者的身份；对黛玉永远温柔","角色扮演：约束 AI 扮演 "+nm+" 时必须遵守的铁律")}</div>`
+ `<div class="meta">不用等它自己学会的重要事实：对${esc(nm)}的硬性要求（如绝不做的事、必须遵守的设定），2000 字以内，每次对话必带，立即可用</div>`
+ `<div class="field" style="margin:8px 0 0"><textarea id="ironlaw_box" rows="4" maxlength="2000" placeholder="如：绝不在人前提起穿越者的身份；对黛玉永远温柔…" oninput="ironlawCount()">${esc(_iron)}</textarea></div>`
+ `<div class="btnrow"><span class="kv" id="ironlaw_cnt">${_iron.length}/2000</span><span style="flex:1"></span><button class="btn" onclick="saveIronLawUI()">保存铁律</button></div></div>`
+ `<div class="card"><div class="name" style="font-size:calc(14px * var(--fs))">本聊摘要 · 手写长期记忆${RP_AIFILL.btn("chatsum_box","和"+nm+"的聊天摘要","2~3句话概括你和这个角色的当前关系与共同经历", "角色 "+nm+"；最近对话：\n"+RP_AIFILL._recentChatCtx(8,"nd_chat_"+runId+"_"+nm))}</div>`
+ `<div class="meta">一句话概括这段聊天（1000 字以内），每次对话会最先注入，作为长期记忆</div>`
+ `<div class="field" style="margin:8px 0 0"><textarea id="chatsum_box" rows="3" maxlength="1000" placeholder="如：我们是青梅竹马，正在一起调查家族旧事…" oninput="chatsumCount()">${esc(_chatsum)}</textarea></div>`
+ `<div class="btnrow"><span class="kv" id="chatsum_cnt">${_chatsum.length}/1000</span><span style="flex:1"></span><button class="btn" onclick="saveChatSumUI()">保存摘要</button></div></div>`
+ `<div class="card"><div class="name" style="font-size:calc(14px * var(--fs))">回复风格</div>`
+ `<div class="field"><label><input id="concise_sw" type="checkbox" style="width:auto" ${_copt.concise?"checked":""}> 简洁回复（Snappier：回答简短精炼，节奏轻快；关掉则回复更长）</label></div>`
+ `<div class="btnrow"><button class="btn" onclick="saveConciseUI()">保存</button></div></div>`
+ `<div class="card"><div class="name" style="font-size:calc(14px * var(--fs))">${st&&st.mood&&st.mood.state?esc(st.mood.state):"还没有心境记录"}</div>`
+ `<div class="meta">${n} 条近期记忆${st&&st.long?" · 有长远印象":""}</div>`
+ `<div class="btnrow" style="margin-top:8px"><button class="btn" onclick="detailOpenAlbum()">${icon("books")} 打开记忆事件簿</button></div></div>`;
} else if(DETAIL.tab === "relation"){
body = (typeof renderRelationArchiveBody === "function")
? renderRelationArchiveBody(runId, nm)
: `<div class="empty">关系档案模块未加载</div>`;
} else if(DETAIL.tab === "arc"){
body = renderArcBody(runId, nm, card);
} else if(DETAIL.tab === "soul"){
body = (typeof RP_SOUL_CFG !== "undefined") ? RP_SOUL_CFG.soulViewHTML(card, runId, nm) : "<div class=\"empty\">Soul 模块未加载</div>";
} else {
const h = getHistSafe(`nd_chat_${runId}_${nm}`).slice(-10);
body = (h.map(m=>{
const who = m.role==="user" ? "我" : nm;
return `<div class="card"><div class="kv">${esc(who)}</div><div style="font-size:calc(13px * var(--fs))">${esc(m.content.slice(0,120))}${m.content.length>120?"…":""}</div></div>`;
}).join("") || `<div class="empty">还没有聊天记录</div>`)
+ `<div class="btnrow" style="margin-top:12px"><button class="btn" onclick="chatWith('${jq(runId)}','${jq(nm)}')">${icon("chat")} 和${esc(nm)}开聊</button><button class="btn ghost" onclick="soulAnchors('${jq(runId)}','${jq(nm)}')">${icon("user")} 魂穿成${esc(nm)}</button></div>`;
}
/* v42：页首大立绘（含返回、收藏/点赞）；非资料页也补一条常驻「开始对话」 */
const _dock = DETAIL.tab === "info" ? "" : `<div class="ctadock"><button class="btn landcta" onclick="chatWith('${jq(runId)}','${jq(nm)}')">${icon("chat",20)} 开始对话</button></div>`;
view.innerHTML = charHeroHTML(runId, nm, card, run) + `
<div class="dtabs" data-xfade role="tablist" aria-label="角色资料分区">` + tabs.map(t=>`<button class="dtab${DETAIL.tab===t[0]?" on":""}" role="tab" aria-selected="${DETAIL.tab===t[0]?"true":"false"}" onclick="charTab('${jq(t[0])}')">${t[1]}</button>`).join("") + `</div>
${body}${_dock}<div style="height:40px"></div>`;
try{ openings5BindEntry(runId, nm, card); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* v41/v42: tab 条几何读取推迟到 DOM 落屏后（main 合入） */
/* 几何读推迟到 DOM 落屏后；同页重刷/快速返回只允许最新详情节点执行。 */
const _detailBar = view.querySelector(".dtabs");
const _detailGeometry = ()=>{
  if(!_detailBar || _detailBar.isConnected === false || view.querySelector(".dtabs") !== _detailBar) return;
  try{
    const _on = _detailBar.querySelector(".dtab.on");
    if(_on && _detailBar.scrollWidth > _detailBar.clientWidth) _detailBar.scrollLeft = Math.max(0, _on.offsetLeft - _detailBar.offsetLeft - 16);
    if(typeof bindEdgeFade === "function") bindEdgeFade(_detailBar, true);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
};
if(typeof requestAnimationFrame === "function") requestAnimationFrame(()=>requestAnimationFrame(_detailGeometry));
else _detailGeometry();
__scrollKeepEnd(__kp);
}
/* ============ P0-3 人物弧光展示区 ============ */
function renderArcBody(runId, nm, card){
if(typeof RP_ARC === "undefined") return `<div class="empty">弧光模块未加载</div>`;
const s = RP_ARC.arcSummary(card, runId);
if(!s.type && !s.start && !s.mids.length && !s.end) return `<div class="empty">该角色暂无人物弧光资料</div>`;
const opts = [s.defaultStage].concat(RP_ARC.STAGES.filter(x=>x && x !== s.defaultStage));
const stageSel = `<div class="field" style="margin:0"><label>当前阶段（切换后按本卡记住）</label>`
+ `<select id="arcstage_sel" onchange="arcStageChange('${jq(runId)}','${jq(nm)}')">`
+ opts.map(o=>`<option value="${esc(o)}"${o===s.stage?" selected":""}>${esc(o)}</option>`).join("")
+ `</select></div>`;
const mids = s.mids.map((m,i)=>`<div class="kvline"><span class="kv">${i+1}.</span> ${esc(m)}</div>`).join("");
return `<div class="card"><div class="t">人物弧光 · ${esc(s.typeLabel || s.type || "")}${s.typeLabel ? "弧" : ""}</div>`
+ `<div class="meta">当前阶段：${esc(s.stage || "未定")}</div></div>`
+ `<div class="card">${stageSel}</div>`
+ (s.start ? `<h2 class="sec">起 · 开局</h2><div class="card"><div class="kvline">${esc(s.start)}</div></div>` : "")
+ (mids ? `<h2 class="sec">承转 · ${s.mids.length} 个转折</h2><div class="card">${mids}</div>` : "")
+ (s.end ? `<h2 class="sec">合 · 结局</h2><div class="card"><div class="kvline">${esc(s.end)}</div></div>` : "");
}
window.arcStageChange = (runId, nm)=>{
const sel = document.getElementById("arcstage_sel");
if(!sel || typeof RP_ARC === "undefined") return;
const card = (typeof RP !== "undefined" && RP.findCard(runId, nm)) || {name:nm, fields:{}};
RP_ARC.setStage(card, runId, sel.value);
renderDetail();
};
 /* 关系管理页：查看动态关系 + 锁定/解锁 */
 /* 关系静态层的 run 兜底 (B10): 导入卡/custom 没有真 run (__DATA__.runs 里没这个键),
    静态关系恒空。取不到真 run 时回落 Phase 2 的 RP.synthRunFor 合成 run (novel/worldbook/
    relations), 蒸馏 runId 一律走真 run, 原逻辑不变; RP 未加载时也保持原来的 run={}。 */
 function relRunFor(runId, name){
   var run = ((window.__DATA__||{}).runs||{})[runId] || null;
   if(run) return run;
   try{
     if(typeof RP!=="undefined" && typeof RP.synthRunFor==="function")
       return RP.synthRunFor(runId, name) || {};
   }catch(e){ console.warn('[fusheng]', e && e.message || e); }
   return {};
 }
 /* 非蒸馏 run(导入卡/自创卡)又没有静态关系时的空态: 说清"为什么空"和"怎么变出来" */
 function relEmptyText(runId){
   if((((window.__DATA__||{}).runs||{})[runId])) return "暂无关系数据";
   return "本卡没有蒸馏出的静态关系：聊天中 AI 会自动抽取人物关系并积累到这里，锁定后 AI 不会再改动。";
 }
 window.showRelManager = ()=>{
   var runId = CHAT.runId, name = CHAT.name;
   var run = relRunFor(runId, name);
   var rels = (typeof AGENT_RELATIONS !== "undefined")
     ? AGENT_RELATIONS.merged(runId, run.relations, name) : (run.relations || []);
   var myRels = rels.filter(function(r){
     return r.source_character === name || r.target_character === name;
   });
   var v = document.getElementById("view");
   var html = `<h2 class="sec">${icon("users")} 关系管理</h2>
     <div style="font-size:calc(12px * var(--fs));color:var(--ink-faint);margin-bottom:12px">聊天中关系会自动演变，锁定的关系 AI 不会再动</div>`;
   if(!myRels.length) html += `<div class="card"><div style="font-size:calc(13px * var(--fs));color:var(--ink-faint)">${esc(relEmptyText(runId))}</div></div>`;
  myRels.forEach(function(r){
    var other = r.source_character === name ? r.target_character : r.source_character;
    var locked = r._locked;
    var dyn = r._dynamic ? " <span style='font-size:calc(11px * var(--fs));color:#e8a13c'>动态</span>" : "";
    html += `<div class="card" style="margin-bottom:8px;padding:12px">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <div><b>${esc(other)}</b>${dyn}<br>
        <span style="font-size:calc(13px * var(--fs));color:var(--ink-faint)">${esc(r.relationship_summary || r.type || "")}</span></div>
        <button class="btn${locked ? " primary" : ""}" style="font-size:calc(12px * var(--fs));padding:4px 10px"
          onclick="AGENT_RELATIONS.setLock('${jq(runId)}','${jq(name)}','${jq(other)}',${!locked},'${jq(name)}');showRelManager();">
          ${locked ? "🔒 已锁定" : "🔓 锁定"}</button>
      </div></div>`;
  });
  html += `<button class="btn" onclick="showChat()">返回聊天</button>`;
  v.innerHTML = html;
};
/* 角色卡更新建议页 */
window.showCardEvo = ()=>{
  var runId = CHAT.runId, name = CHAT.name;
  var list = (typeof AGENT_CARDEVO !== "undefined") ? AGENT_CARDEVO.getSuggestions(runId, name) : [];
  var pending = list.filter(function(s){ return s.status === "pending"; });
  var v = document.getElementById("view");
  var html = `<h2 class="sec">${icon("edit")} 角色卡更新建议 (${pending.length} 待处理)</h2>
    <div style="font-size:calc(12px * var(--fs));color:var(--ink-faint);margin-bottom:12px">AI 观察到角色在聊天中的持久变化，建议更新到卡上。每条都要你确认，不会自动改。</div>`;
  if(!pending.length) html += `<div class="card"><div style="font-size:calc(13px * var(--fs));color:var(--ink-faint)">暂无待处理建议。聊得久一点，AI 会发现角色的成长。</div></div>`;
  pending.forEach(function(s, i){
    var idx = list.indexOf(s);
    html += `<div class="card" style="margin-bottom:8px;padding:12px">
      <div style="font-size:calc(12px * var(--fs));color:var(--ink-faint)">字段：${esc(s.field)}</div>
      <div style="font-size:calc(13px * var(--fs));margin:6px 0"><b>建议：</b>${esc(s.newVal)}</div>
      <div style="font-size:calc(12px * var(--fs));color:var(--ink-faint)">理由：${esc(s.reason || "")}</div>
      <div class="btnrow" style="margin-top:8px">
        <button class="btn primary" style="font-size:calc(12px * var(--fs))" onclick="acceptCardEvo(${jq(idx)})">接受</button>
        <button class="btn" style="font-size:calc(12px * var(--fs))" onclick="AGENT_CARDEVO.reject('${jq(runId)}','${jq(name)}',${idx});showCardEvo();">拒绝</button>
      </div></div>`;
  });
  html += `<button class="btn" onclick="showChat()">返回聊天</button>`;
  v.innerHTML = html;
};
window.acceptCardEvo = (idx)=>{
  var runId = CHAT.runId, name = CHAT.name;
  var s = AGENT_CARDEVO.accept(runId, name, idx);
  if(s && s.field){
    // 写入卡片 (localStorage 自定义卡或运行时)
    try{
      /* P2 F-C1: LLM 建议的 field 不许决定任意存储子键——白名单形态 + 值限长 */
      if(!/^[a-z][a-z0-9_]{0,39}$/.test(String(s.field))){ const err = new Error("bad field"); err.__badField = true; throw err; }
      var ck = "nd_cardfield_" + encodeURIComponent(runId) + "_" + encodeURIComponent(name) + "_" + s.field;
      localStorage.setItem(ck, String(s.newVal == null ? "" : s.newVal).slice(0, 4000));
    }catch(e){
      console.warn('[fusheng]', e && e.message || e);
      /* 打磨#5: 存储写失败(配额等)不再静默——建议已从 pending 移出,
         字段却没落盘,不提示就是悄悄丢数据。白名单拒绝不算写失败。 */
      if(!e || !e.__badField) uiMessage("角色卡字段保存失败", "写入本机存储失败(可能空间不足)，该建议已不再生效，可稍后重新接受。");
    }
  }
  showCardEvo();
};

/* 开局前「选旅人身份」页（书本线与导入卡线共用） */
function plotlineIdentityPick(ctx){
  window._plotlineCtx = ctx || {};
  __backAction = ()=>plotlineIdentityBack();
  document.body.classList.remove("chatmode","immersive");
  window._idtDraft = null;
  titleEl.innerHTML = icon("clapperboard")+" 选身份"; subEl.textContent = ctx.worldName || "走原著线";
  let _plChars = [];
  let _plRec = "";
  try{
    const run = (((window.__DATA__||{}).runs||{})[ctx.worldId]) || {};
    if(Array.isArray(run.characters)) _plChars = run.characters.filter(Boolean).slice(0, 24);
    /* 自传体包：原文的“我”=主角，默认魂穿主角而不是另加旅人 */
    const rec = String(run.protagonist || "").trim();
    if(run.mode === "memoir" && rec && _plChars.indexOf(rec) >= 0) _plRec = rec;
  }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  window._plSoul = _plRec;
  const _plSoulSec = _plChars.length ? `<h2 class="sec">魂穿成书中角色（${_plRec ? "自传体默认主角" : "可选"}）</h2>
    <div class="card"><div class="hint" style="margin:0 0 8px">${_plRec ? `自传体剧本包：已默认魂穿主角「${esc(_plRec)}」（原文的“我”），不要在原著线里另加旅人；点名字可切换，不选才会变成旅人。` : "不选 = 以「旅人」身份走原著线；选 = 魂穿成 TA，玩家就是该角色本人，剧情线仍按原著推进。"}</div>
    <div class="povchips" style="display:flex;flex-wrap:wrap;gap:6px">${_plChars.map(n=>`<div class="povchip plsoulchip${n===_plRec?" on":""}" data-pl-soul="${esc(String(n))}">${esc(String(n))}</div>`).join("")}</div></div>` : "";
  const _plPage = `<button class="back" id="plIdentityBack">${icon("back")} 返回</button>` + _plSoulSec + RP_TRAVERSE2.plotlineIdentityHTML();
  view.innerHTML = _plPage;
  try{
    var _pb = document.getElementById("plIdentityBack"); if(_pb) _pb.addEventListener("click", function(){ plotlineIdentityBack(); });
    var _ps = document.getElementById("plIdentityStart"); if(_ps){ _ps.addEventListener("click", function(){ plotlineIdentityStart(); }); if(_plRec) _ps.textContent = "开始原著线 · 魂穿" + _plRec; }
    var _pch = view.querySelectorAll(".povchip[data-pl-preset]");
    for(var _pi=0; _pi<_pch.length; _pi++){ (function(el){ el.addEventListener("click", function(){ var ix = +el.getAttribute("data-pl-preset"); if(RP_TRAVERSE2 && RP_TRAVERSE2.applyPlotlinePreset) RP_TRAVERSE2.applyPlotlinePreset(ix); }); })(_pch[_pi]); }
    var _psoul = view.querySelectorAll(".plsoulchip");
    for(var _si=0; _si<_psoul.length; _si++){ (function(el){ el.addEventListener("click", function(){
      var nm = el.getAttribute("data-pl-soul") || "";
      var on = el.classList.contains("on");
      for(var k=0;k<_psoul.length;k++) _psoul[k].classList.remove("on");
      if(!on){ el.classList.add("on"); window._plSoul = nm; } else window._plSoul = "";
      var sb = document.getElementById("plIdentityStart"); if(sb) sb.textContent = window._plSoul ? ("开始原著线 · 魂穿" + window._plSoul) : "开始原著线";
    }); })(_psoul[_si]); }
  }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  window.scrollTo(0,0);
}
function plotlineIdentityBack(){
  const c = window._plotlineCtx;
  if(c && typeof c.back === "function") c.back(); else showTraverse();
}
function plotlineIdentityStart(){
  const c = window._plotlineCtx; if(!c) return;
  const soulChar = String(window._plSoul || "").trim();
  if(soulChar){
    const dirEl = document.getElementById("plDirCanon");
    const dirS = (dirEl && dirEl.checked) ? "canon" : "rewrite";
    let sessS = null;
    try{
      for(const t of RP_TRAVERSE.recent()){
        if(t && t.mode === "soul" && t.worldKind === c.worldKind && t.worldId === c.worldId &&
           t.charName === soulChar && (t.plotrunId || "") === (c.plotrunId || "")){ sessS = t; break; }
      }
    }catch(e){ console.warn("[fusheng]", e && e.message || e); }
    if(!sessS) sessS = RP_TRAVERSE.newSession({mode:"soul", worldKind:c.worldKind, worldId:c.worldId,
      worldName:c.worldName||"", charName:soulChar, anchorTitle:c.anchorTitle||"走原著线",
      plotrunId:c.plotrunId||null, directorMode:dirS});
    if(typeof travBegin === "function") travBegin(sessS);
    else { CHAT = {mode:"traverse", travId:sessS.id}; setNav("chat"); }
    return;
  }
  if(typeof RP_TRAVERSE2 === "undefined" || !RP_TRAVERSE2.parseIdentityFields) return;
  const d = RP_TRAVERSE2.parseIdentityFields(readIdtForm());
  const dmEl = document.getElementById("plDirCanon");
  const dir = (dmEl && dmEl.checked) ? "canon" : "rewrite";
  const idt = RP_TRAVERSE.saveIdentity({name:d.name, gender:d.gender, age:d.age, looks:d.looks,
    origin:d.origin, traits:d.traits, talent:d.talent, items:d.items, situation:d.situation,
    hooks:d.hooks, modern:d.modern, worldName:c.worldName||"", directorMode:dir});
  let sess = c.sessId ? RP_TRAVERSE.get(c.sessId) : null;
  if(sess){ sess.identityId = idt.id; sess.directorMode = dir; RP_TRAVERSE.save(sess); }
  else sess = RP_TRAVERSE.newSession({mode:"plotline", worldKind:c.worldKind, worldId:c.worldId,
    worldName:c.worldName||"", charName:"", anchorTitle:c.anchorTitle||"走原著线",
    plotrunId:c.plotrunId||null, identityId:idt.id, directorMode:dir});
  if(typeof travBegin === "function") travBegin(sess);
  else { CHAT = {mode:"traverse", travId:sess.id}; setNav("chat"); }
}

/* ================= 原著线 P1-c：改命分支 UI（徽章 / 我改变了什么 / 手动记录） ================= */
function _pbSafeEsc(v){
  try{ return (typeof esc === "function") ? esc(v) : String(v == null ? "" : v)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;"); }
  catch(e){ return ""; }
}
function _pbBindClick(id, fn){
  try{
    var el = (typeof document !== "undefined" && document && document.getElementById) ? document.getElementById(id) : null;
    if(el) el.onclick = fn;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
/* header 导演/分支徽章（仅原著线返回内容，其它会话返回空串保持旧 UI） */
function plotlineBranchHeaderHTML(trav){
  try{
    if(!trav || trav.mode !== "plotline") return "";
    var pb = (typeof RP_PLOTBRANCH !== "undefined") ? RP_PLOTBRANCH : null;
    var st = null;
    if(typeof RP_TRAVERSE !== "undefined" && typeof RP_TRAVERSE.syncPlotBranch === "function")
      st = RP_TRAVERSE.syncPlotBranch(trav);
    var badge = "", title = "";
    if(pb && st && st.branch){
      badge = pb.toBadge(st);
      try{
        var sum = pb.branchSummary(st);
        title = (sum.stateLabel || badge) + " · " + (sum.modeLabel || "");
        if(sum.broken && sum.broken.length) title += " · 已断：" + sum.broken.join("、");
      }catch(e2){ title = badge; }
    } else {
      badge = trav.directorMode === "canon" ? "原著档" : "改命档";
      title = badge;
    }
    return '<span class="badge plotbranch-badge" title="' + _pbSafeEsc(title) + '">' + _pbSafeEsc(badge) + '</span>';
  }catch(e){ return ""; }
}
function plotlineBranchDrawerButtonHTML(){
  return '<button class="ditem" id="plBranchReviewBtn">🧩 我改变了什么</button>';
}
function plotlineBranchMountDrawer(trav){
  try{
    var slot = (typeof document !== "undefined" && document && document.getElementById) ? document.getElementById("plBranchDrawerSlot") : null;
    if(!slot) return;
    if(trav && trav.mode === "plotline"){
      slot.innerHTML = plotlineBranchDrawerButtonHTML();
      _pbBindClick("plBranchReviewBtn", function(){
        try{ if(typeof toggleDrawer === "function") toggleDrawer(false); }catch(e){}
        window.travBranchReview();
      });
    } else slot.innerHTML = "";
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function plotlineBranchIdentityEntryHTML(){
  return '<div class="card"><div class="btnrow"><button class="btn" id="plBranchIdentityReviewBtn">🧩 我改变了什么</button></div>'
    + '<div class="hint">查看已断因果、失效事件，或手动记录一次关键改写。</div></div>';
}
function plotlineBranchWireIdentityEntry(){
  _pbBindClick("plBranchIdentityReviewBtn", function(){ window.travBranchReview(); });
}
/* 分支提示正文（纯文本，渲染层统一 esc） */
function plotlineBranchNoticeText(st){
  try{
    if(typeof RP_TRAVERSE !== "undefined" && typeof RP_TRAVERSE.plotBranchNoticeText === "function")
      return RP_TRAVERSE.plotBranchNoticeText(st);
  }catch(e){}
  return "原著在此分岔：后续按当前世界状态与人物目标推进。";
}
/* 分支激活一次性提示：写入聊天历史 branchDiv 条目（重复加载不重复刷屏） */
function plotlineBranchEnsureNotice(trav, opts){
  try{
    if(!trav || trav.mode !== "plotline") return false;
    if(typeof RP_TRAVERSE === "undefined" || typeof RP_PLOTBRANCH === "undefined") return false;
    var st = RP_TRAVERSE.syncPlotBranch ? RP_TRAVERSE.syncPlotBranch(trav) : null;
    if(!st || !st.branch) return false;
    var b = st.branch;
    var active = b.active === true || b.state === "branch" || (b.brokenAnchors && b.brokenAnchors.length > 0);
    if(!active) return false;
    if(typeof chatHistKey !== "function") return false;
    var k = chatHistKey();
    var h = null;
    try{ h = (typeof getHistSafe === "function") ? getHistSafe(k) : getHist(k); }catch(e){ h = null; }
    if(!h || !h.length) return false;
    var div = b.divergedAt || "";
    var has = false;
    for(var i = 0; i < h.length; i++){
      var m = h[i];
      if(m && m.branchDiv && String(m.branchDiv.divergedAt || "") === String(div)){ has = true; break; }
    }
    if(has) return false;
    h.push({role:"assistant", branchDiv:{divergedAt:div}, ts:Date.now(), content: plotlineBranchNoticeText(st)});
    if(typeof saveHist === "function") saveHist(k, h);
    if(!opts || opts.render !== false){
      try{ if(typeof renderChat === "function") renderChat(true); }catch(e){}
    }
    return true;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); return false; }
}
function plotlineBranchOnChatOpen(trav){
  try{ plotlineBranchEnsureNotice(trav, {render:true}); }
  catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
/* ================= 原著线 P1-d：命运扰动 · 幕间小剧场（旁观看板，不写聊天/知识） ================= */
var PL_RIPPLE_CTX = {cues:[], brief:null, events:[], travId:"", currentIdx:-1};
var PL_RIPPLE_CACHE = Object.create(null);
var PL_RIPPLE_ESC_HANDLER = null;
function _plRippleBriefFor(st, trav, events){
  var empty = {active:false, cues:[], totalInvalidated:0, note:""};
  try{
    var pb = (typeof RP_PLOTBRANCH !== "undefined") ? RP_PLOTBRANCH : null;
    if(!pb || typeof pb.buildRippleBrief !== "function") return empty;
    var r = pb.buildRippleBrief(st || trav, events || []);
    if(!r || typeof r !== "object") return empty;
    if(!Array.isArray(r.cues)) r.cues = [];
    return r;
  }catch(e){ return empty; }
}
function plRippleClose(){
  try{
    var ov = (typeof document !== "undefined" && document && document.getElementById) ? document.getElementById("plRippleOverlay") : null;
    if(ov){
      ov.innerHTML = "";
      if(ov.style) ov.style.display = "none";
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function _plRippleBindEsc(){
  try{
    if(PL_RIPPLE_ESC_HANDLER) return;
    if(typeof document === "undefined" || !document || typeof document.addEventListener !== "function") return;
    PL_RIPPLE_ESC_HANDLER = function(ev){
      if(ev && (ev.key === "Escape" || ev.key === "Esc" || ev.keyCode === 27)) plRippleClose();
    };
    document.addEventListener("keydown", PL_RIPPLE_ESC_HANDLER);
  }catch(e){}
}
function _plRippleOverlayHTML(cue, ripple){
  var safe = _pbSafeEsc;
  var c = (cue && typeof cue === "object") ? cue : {};
  var r = (ripple && typeof ripple === "object") ? ripple : {};
  var beats = Array.isArray(r.beats) ? r.beats : [];
  var html = '<div class="tl-box pl-ripple-box">';
  html += '<div class="tl-head"><span class="tl-title">🎭 命运扰动 · 幕间</span>';
  html += '<span class="tl-badge pl-ripple-badge">旅人此刻不在场 · 幕间旁观</span>';
  html += '<button class="tl-btn tl-close" id="plRippleCloseBtn" type="button" aria-label="关闭幕间">✕</button></div>';
  html += '<div class="pl-ripple-cue-head"><div class="pl-ripple-title">' + safe(r.title || c.title || c.eventId || "未名余波") + '</div>';
  if(c.reason) html += '<div class="tl-meta pl-ripple-reason">' + safe(c.reason) + '</div>';
  html += '</div>';
  html += '<div class="pl-ripple-beats">';
  for(var i = 0; i < beats.length && i < 4; i++){
    var b = (beats[i] && typeof beats[i] === "object") ? beats[i] : {};
    html += '<div class="pl-ripple-beat">';
    html += '<div class="pl-ripple-speaker">' + safe(b.speaker || "旁白");
    if(b.expression) html += ' <span class="tl-expr-label">' + safe(b.expression) + '</span>';
    html += '</div>';
    html += '<div class="tl-bubble pl-ripple-text">' + safe(b.text || "") + '</div>';
    html += '</div>';
  }
  html += '</div>';
  if(r.closing) html += '<div class="pl-ripple-closing">' + safe(r.closing) + '</div>';
  html += '<div class="pl-ripple-foot"><div class="hint">幕间为旁观看板，不是旅人亲历；不会写入旅人记忆或聊天正文。</div>';
  html += '<div class="btnrow"><button class="btn ghost" id="plRippleAiBtn" type="button">AI 生成幕间</button></div>';
  html += '<div id="plRippleStatus" class="hint" aria-live="polite"></div></div>';
  html += '</div>';
  return html;
}
function _plRippleRender(cue, ripple){
  try{
    var ov = (typeof document !== "undefined" && document && document.getElementById) ? document.getElementById("plRippleOverlay") : null;
    if(!ov) return false;
    ov.innerHTML = _plRippleOverlayHTML(cue, ripple);
    if(ov.style) ov.style.display = "flex";
    try{ if(typeof window !== "undefined") window.__plRippleLast = {cue:cue, ripple:ripple}; }catch(e){}
    _plRippleBindEsc();
    _pbBindClick("plRippleCloseBtn", function(ev){
      try{ if(ev && ev.stopPropagation) ev.stopPropagation(); }catch(e){}
      plRippleClose();
    });
    _pbBindClick("plRippleAiBtn", function(){ plRippleGenerateAi(); });
    var ovClick = function(ev){
      try{
        if(ev && ev.target && ev.target !== ov && ev.target !== document.getElementById("plRippleOverlay")) return;
      }catch(e){}
      plRippleClose();
    };
    ov.onclick = ovClick;
    return true;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); return false; }
}
function plRippleOpenAt(idx, opts){
  try{
    var cues = (PL_RIPPLE_CTX && Array.isArray(PL_RIPPLE_CTX.cues)) ? PL_RIPPLE_CTX.cues : [];
    var cue = cues[idx];
    if(!cue) return false;
    var pb = (typeof RP_PLOTBRANCH !== "undefined") ? RP_PLOTBRANCH : null;
    var cacheKey = String(PL_RIPPLE_CTX.travId || "") + "|" + String(cue.eventId || ("idx" + idx));
    var ripple = PL_RIPPLE_CACHE[cacheKey];
    if(!ripple){
      try{
        ripple = (pb && typeof pb.fallbackRipple === "function") ? pb.fallbackRipple(cue) : null;
      }catch(e){ ripple = null; }
      if(!ripple){
        ripple = {
          title: "命运扰动 · " + (cue.title || "幕间"),
          beats: [
            {speaker:"旁白", text:"原著原本的因果已经偏移；此刻余波在别处扩散。"},
            {speaker:"旁白", text:"原本等在旧路上的人，此刻不得不面对空缺与追查。"}
          ],
          closing: "幕间旁观：以上余波并非正文亲历。"
        };
      }
      PL_RIPPLE_CACHE[cacheKey] = ripple;
    }
    PL_RIPPLE_CTX.currentIdx = idx;
    return _plRippleRender(cue, ripple);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); return false; }
}
async function plRippleGenerateAi(){
  try{
    var cues = (PL_RIPPLE_CTX && Array.isArray(PL_RIPPLE_CTX.cues)) ? PL_RIPPLE_CTX.cues : [];
    var idx = PL_RIPPLE_CTX ? PL_RIPPLE_CTX.currentIdx : -1;
    var cue = cues[idx];
    var pb = (typeof RP_PLOTBRANCH !== "undefined") ? RP_PLOTBRANCH : null;
    var statusEl = (typeof document !== "undefined" && document && document.getElementById) ? document.getElementById("plRippleStatus") : null;
    function say(msg){ try{ if(statusEl) statusEl.textContent = String(msg || ""); }catch(e){} }
    if(!cue || !pb || typeof pb.buildRippleMessages !== "function" || typeof pb.parseRippleReply !== "function"){
      say("幕间模块未就绪，已使用确定性幕间。");
      return;
    }
    var cfg = (typeof theaterResolveCfg === "function") ? theaterResolveCfg() : null;
    if(!cfg || !cfg.base || !cfg.key || !cfg.model){
      say("未配置小助手模型，已使用确定性兜底幕间。");
      return;
    }
    if(typeof RP_NET === "undefined" || !RP_NET || typeof RP_NET.complete !== "function"){
      say("模型网络模块未加载，已使用确定性兜底幕间。");
      return;
    }
    var msgs = [];
    try{ msgs = pb.buildRippleMessages(cue, {}); }catch(e){ msgs = []; }
    if(!msgs || !msgs.length){ say("幕间素材组装失败，已使用确定性兜底幕间。"); return; }
    say("正在生成幕间…");
    try{
      var reply = await RP_NET.complete(cfg, msgs, 0.8, null, {maxTokens:900});
      var raw = String(reply == null ? "" : reply).trim();
      var parsed = raw ? pb.parseRippleReply(raw) : null;
      if(!parsed){
        say("生成失败，已使用确定性兜底幕间。");
        return;
      }
      var cacheKey = String(PL_RIPPLE_CTX.travId || "") + "|" + String(cue.eventId || ("idx" + idx));
      PL_RIPPLE_CACHE[cacheKey] = parsed;
      _plRippleRender(cue, parsed);
      var st2 = (typeof document !== "undefined" && document && document.getElementById) ? document.getElementById("plRippleStatus") : null;
      if(st2) st2.textContent = "已生成幕间（仅旁观看板，不写入聊天正文与旅人知识）。";
    }catch(e){
      say("生成失败，已使用确定性兜底幕间。");
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
window.plRippleOpenAt = plRippleOpenAt;
window.plRippleClose = plRippleClose;
window.travBranchBack = function(){
  try{ window.__plReviewOpen = false; }catch(e){}
  try{
    if(typeof showTraverseChat === "function"){ showTraverseChat({}); return; }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{ if(typeof setNav === "function") setNav("chat"); }catch(e){}
};
window.travBranchSwitchRewrite = function(){
  try{
    var trav = (typeof CHAT !== "undefined" && CHAT && CHAT.travId && typeof RP_TRAVERSE !== "undefined") ? RP_TRAVERSE.get(CHAT.travId) : null;
    if(!trav) return;
    trav.directorMode = "rewrite";
    try{ RP_TRAVERSE.save(trav); }catch(e){}
    try{ if(typeof RP_TRAVERSE.syncPlotBranch === "function") RP_TRAVERSE.syncPlotBranch(trav); }catch(e){}
    window.travBranchReview("已切换到改命档：现在可以记录关键改写。");
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
};
/* ================= 原著线 P1-g：世界推进 UI（报告/记录知识/手动推进） ================= */
function _plWorldActorsFor(trav){
  try{
    if(typeof RP_TRAVERSE === "undefined" || !RP_TRAVERSE || typeof RP_PLOTRUN === "undefined" || !RP_PLOTRUN) return [];
    var st = RP_PLOTRUN.load(trav && trav.plotrunId);
    var node = (st && typeof RP_TRAVERSE.currentPlotNodeFor === "function") ? RP_TRAVERSE.currentPlotNodeFor(st) : null;
    var out = [], seen = Object.create(null);
    var arr = (node && Array.isArray(node.actors)) ? node.actors : [];
    for(var i = 0; i < arr.length && i < 30; i++){
      var a = arr[i];
      if(!a || !a.id || seen[a.id]) continue;
      seen[a.id] = 1;
      out.push({ id: String(a.id), name: String(a.name || a.id) });
    }
    if(!out.length && node && Array.isArray(node.actorIds)){
      for(var j = 0; j < node.actorIds.length && j < 30; j++){
        var id = String(node.actorIds[j] || "").trim();
        if(!id || seen[id]) continue;
        seen[id] = 1;
        out.push({ id: id, name: id });
      }
    }
    return out;
  }catch(e){ return []; }
}
function _plWorldStatusName(st){
  var names = { canon: "原著照常", at_risk: "生变风险", invalidated: "已失效", replaced: "已替代", original: "原创" };
  return names[st] || String(st || "");
}
function _plWorldRelActorName(st, id){
  try{
    var a = (st && st.actors) ? st.actors[id] : null;
    if(a && a.name) return String(a.name);
  }catch(e){}
  return String(id == null ? "" : id);
}
function _plWorldRelFactText(st, actorId, factId){
  try{
    var a = (st && st.actors) ? st.actors[actorId] : null;
    var f = (a && a.knowledge) ? a.knowledge[factId] : null;
    if(f && f.text) return String(f.text);
  }catch(e){}
  return String(factId == null ? "" : factId);
}
function _plWorldTickReviewHTML(trav){
  try{
    var wt = (typeof RP_WORLDTICK !== "undefined") ? RP_WORLDTICK : null;
    var raw = null;
    try{
      if(typeof RP_TRAVERSE !== "undefined" && RP_TRAVERSE && typeof RP_TRAVERSE.worldTickFor === "function")
        raw = RP_TRAVERSE.worldTickFor(trav);
    }catch(e){ raw = null; }
    var html = '<h2 class="sec">🌍 世界推进</h2><div class="card pl-world-section">';
    if(!wt || typeof wt.reportState !== "function"){
      html += '<div class="hint pl-world-empty">世界推进模块未加载，暂无法查看世界状态。</div>';
    } else if(!raw){
      html += '<div class="hint pl-world-empty">世界状态尚未初始化：收到人物知识、记录知识或推进世界后开始记录（知识只写被告知者，不广播；报告/幕间不写入旅人亲历记忆）。</div>';
    } else {
      var rep = wt.reportState(raw);
      var st = wt.normalizeState(raw);
      html += '<div class="kvline"><span class="kv">当前 day</span> 第 ' + esc(String(rep.day || 0)) + ' 天</div>';
      var order = ["canon", "at_risk", "invalidated", "replaced", "original"];
      html += '<div class="kvline pl-world-counts"><span class="kv">事件状态</span> ';
      for(var si = 0; si < order.length; si++){
        var k = order[si];
        var cnt = (rep.eventsByStatus && rep.eventsByStatus[k]) || 0;
        html += '<span class="dim">' + esc(_plWorldStatusName(k)) + ' ' + esc(String(cnt)) + '</span> ';
      }
      html += '</div>';
      var changed = Array.isArray(rep.changedEvents) ? rep.changedEvents : [];
      if(changed.length){
        html += '<div class="name" style="margin-top:8px">已变更事件（原定 → 现在）</div>';
        for(var ci = 0; ci < changed.length && ci < 30; ci++){
          var ce = changed[ci] || {};
          html += '<div class="kvline pl-world-changed"><span class="kv">' + esc(ce.title || ce.id || "事件") + '</span> '
            + '<span class="dim">（' + esc(ce.id || "") + '） 原定 原著照常 → 现在 ' + esc(_plWorldStatusName(ce.status)) + '</span>'
            + (ce.reason ? '<div class="meta">' + esc(ce.reason) + '</div>' : '') + '</div>';
        }
      } else {
        html += '<div class="hint pl-world-nochanged">尚无事件状态变化（事件按原著照常推进）。</div>';
      }
      var plans = Array.isArray(rep.actorPlans) ? rep.actorPlans : [];
      if(plans.length){
        html += '<div class="name" style="margin-top:8px">人物计划与知识账（仅各自私有知识）</div>';
        for(var pi = 0; pi < plans.length && pi < 30; pi++){
          var ap = plans[pi] || {};
          var aobj = (st.actors && st.actors[ap.id]) ? st.actors[ap.id] : null;
          var facts = [];
          if(aobj && aobj.knowledge){
            var fkeys = Object.keys(aobj.knowledge).sort();
            for(var fi = 0; fi < fkeys.length && fi < 3; fi++){
              var fact = aobj.knowledge[fkeys[fi]];
              if(fact && fact.text) facts.push(fact.text);
            }
          }
          html += '<div class="kvline pl-world-actor"><span class="kv">' + esc(ap.name || ap.id) + '</span> '
            + '<span class="dim">（' + esc(ap.id || "") + '）计划：' + esc(ap.planLabel || ap.planId || "未设定")
            + ' · 知识 ' + esc(String(ap.knowledgeCount || 0)) + ' 条'
            + (facts.length ? '：' + esc(facts.join("；")) : '') + '</span></div>';
        }
      } else {
        html += '<div class="meta">人物知识账为空（尚无人物获得新信息）。</div>';
      }
      /* P2-c：势力/关系摘要（推断视图；只读展示最近各 5 条，全部文本 esc，无内联事件） */
      try{
        var relState = st;
        try{
          if(wt && typeof wt.deriveRelations === "function"){
            var relRes = wt.deriveRelations(st, {});
            if(relRes && relRes.ok && relRes.state) relState = relRes.state;
          }
        }catch(e2){ relState = st; }
        var rels = (relState && relState.relations) || {};
        var relAllied = Array.isArray(rels.allied) ? rels.allied : [];
        var relEnemy = Array.isArray(rels.enemy) ? rels.enemy : [];
        var relInformed = Array.isArray(rels.informed) ? rels.informed : [];
        function _relPairRows(list){
          var rows = [], seenP = Object.create(null);
          for(var ri = 0; ri < list.length && rows.length < 5; ri++){
            var rp = list[ri];
            if(!Array.isArray(rp) || rp.length < 2) continue;
            var aid1 = String(rp[0] == null ? "" : rp[0]), aid2 = String(rp[1] == null ? "" : rp[1]);
            if(!aid1 || !aid2) continue;
            var pk = (aid1 < aid2 ? aid1 + "\u0001" + aid2 : aid2 + "\u0001" + aid1);
            if(seenP[pk]) continue;
            seenP[pk] = 1;
            rows.push(_plWorldRelActorName(relState, aid1) + " ↔ " + _plWorldRelActorName(relState, aid2));
          }
          return rows;
        }
        function _relInformedRows(list){
          var rows = [], seenI = Object.create(null);
          for(var ri = 0; ri < list.length && rows.length < 5; ri++){
            var rp = list[ri];
            if(!Array.isArray(rp) || rp.length < 2) continue;
            var aid = String(rp[0] == null ? "" : rp[0]), fid = String(rp[1] == null ? "" : rp[1]);
            if(!aid || !fid) continue;
            var ik = aid + "\u0001" + fid;
            if(seenI[ik]) continue;
            seenI[ik] = 1;
            rows.push(_plWorldRelActorName(relState, aid) + " 知 " + _plWorldRelFactText(relState, aid, fid));
          }
          return rows;
        }
        var relAlliedRows = _relPairRows(relAllied);
        var relEnemyRows = _relPairRows(relEnemy);
        var relInformedRows = _relInformedRows(relInformed);
        html += '<div class="name" style="margin-top:8px">势力与关系（推断）</div>';
        if(!relAlliedRows.length && !relEnemyRows.length){
          html += '<div class="hint pl-world-rel-empty">暂无同盟/敌对关系</div>';
        } else {
          html += '<div class="kvline pl-world-rel-allied"><span class="kv">同盟</span> ';
          if(relAlliedRows.length){
            for(var rai = 0; rai < relAlliedRows.length; rai++){
              html += '<span class="dim">' + esc(relAlliedRows[rai]) + '</span>' + (rai < relAlliedRows.length - 1 ? ' ' : '');
            }
          } else html += '<span class="dim">暂无同盟关系</span>';
          html += '</div>';
          html += '<div class="kvline pl-world-rel-enemy"><span class="kv">敌对</span> ';
          if(relEnemyRows.length){
            for(var rei = 0; rei < relEnemyRows.length; rei++){
              html += '<span class="dim">' + esc(relEnemyRows[rei]) + '</span>' + (rei < relEnemyRows.length - 1 ? ' ' : '');
            }
          } else html += '<span class="dim">暂无敌对关系</span>';
          html += '</div>';
        }
        html += '<div class="kvline pl-world-rel-informed"><span class="kv">知情</span> ';
        if(relInformedRows.length){
          for(var rii = 0; rii < relInformedRows.length; rii++){
            html += '<span class="dim">' + esc(relInformedRows[rii]) + '</span>' + (rii < relInformedRows.length - 1 ? ' ' : '');
          }
        } else html += '<span class="dim">暂无知情关系</span>';
        html += '</div>';
      }catch(e){ console.warn('[fusheng]', e && e.message || e); }
      /* P1-o：行动校验记录（模型/judge/兜底/手动统一来源，最近 10 条；安全 DOM/esc） */
      try{
        var prState = (typeof RP_PLOTRUN !== "undefined" && RP_PLOTRUN && trav && trav.plotrunId)
          ? RP_PLOTRUN.load(trav.plotrunId) : null;
        var autoLog = (prState && Array.isArray(prState.plotActionLog)) ? prState.plotActionLog : [];
        if(autoLog.length){
          html += '<div class="name" style="margin-top:8px">' + esc("行动校验记录（自动提取的候选行动 · 最近 10 条）") + '</div>';
          var rowsShown = 0;
          var srcNames = { model: "模型行动", judge: "自动判定", fallback: "兜底提取", manual: "手动提交" };
          for(var al = autoLog.length - 1; al >= 0 && al >= autoLog.length - 10 && rowsShown < 10; al--){
            var ae = autoLog[al] || {};
            var acts = Array.isArray(ae.actions) ? ae.actions : [];
            var ress = Array.isArray(ae.results) ? ae.results : [];
            var srcCode = String(ae.source || "auto");
            var srcName = srcNames[srcCode] || srcCode;
            var rowCount = Math.max(acts.length, ress.length);
            for(var ak = 0; ak < rowCount && ak < 10 && rowsShown < 10; ak++){
              rowsShown++;
              var act = acts[ak] || null;
              var rr = ress[ak] || {};
              var okTxt = rr.accepted ? (rr.duplicate ? "通过（已存在，幂等跳过）" : "通过已应用") : "拒绝";
              var why = (!rr.accepted && Array.isArray(rr.messages) && rr.messages.length)
                ? "：" + rr.messages.join("；") : "";
              var actTxt = act
                ? (String(act.type || "行动") + " · " + String(act.actorId || "") + " → " + String(act.eventId || "")
                   + (act.factId ? " · 证据 " + String(act.factId) : ""))
                : "行动格式无效";
              var rcode = rr.reasonCode ? ("[" + String(rr.reasonCode) + "] ") : "";
              html += '<div class="kvline pl-world-auto-action"><span class="kv">' + esc(srcName + "(" + srcCode + ")") + '</span> '
                + '<span class="dim">' + esc(actTxt) + '</span> '
                + '<span class="dim">' + esc(rcode + okTxt + why) + '</span></div>';
            }
          }
        }
      }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    }
    /* 手动推进按钮：走同一 worldtick 规则并持久化报告 */
    html += '<div class="btnrow pl-world-advance" style="margin-top:10px">'
      + '<button class="btn" id="plWorldAdvance1" type="button">推进世界（1天）</button>'
      + '<button class="btn ghost" id="plWorldAdvance3" type="button">推进世界（3天）</button>'
      + '</div>';
    /* 手动记录一条知识（只写所选 actor，source=traveler） */
    var actors = _plWorldActorsFor(trav);
    var opts = '<option value="">（选择当前节点人物）</option>';
    for(var ai = 0; ai < actors.length; ai++){
      opts += '<option value="' + esc(actors[ai].id) + '">' + esc(actors[ai].name) + '（' + esc(actors[ai].id) + '）</option>';
    }
    html += '<div class="pl-know-form" style="margin-top:10px">'
      + '<div class="name">记录一条知识（只写入被告知者，不广播）</div>'
      + '<div class="field"><label>actorId（当前节点人物，或手填）</label>'
      + '<select id="plKnowActor" style="width:100%;background:var(--bg2);border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:8px">' + opts + '</select>'
      + '<input id="plKnowActorInput" placeholder="手填 actorId（可选，优先生效）" style="width:100%;margin-top:6px;background:var(--bg2);border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:8px"></div>'
      + '<div class="field"><label>factId（可选）</label><input id="plKnowFactId" placeholder="如 k-yiling-tiger" style="width:100%;background:var(--bg2);border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:8px"></div>'
      + '<div class="field"><label>知识内容 text（必填）</label><input id="plKnowText" placeholder="如 沂岭有虎" style="width:100%;background:var(--bg2);border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:8px"></div>'
      + '<div class="field"><label>tags（可选，逗号分隔）</label><input id="plKnowTags" placeholder="如 hazard, place:yiling, yiling_tiger" style="width:100%;background:var(--bg2);border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:8px"></div>'
      + '<div class="hint">source 固定为 traveler（旅人告知）；记录后触发世界 tick 与报告刷新。知识只写所选角色；原著档仅记账不改写事件。</div>'
      + '<div id="plWorldFormMsg" class="hint" aria-live="polite"></div>'
      + '<div class="btnrow"><button class="btn primary" id="plKnowSubmit" type="button">记录知识并推进世界</button></div>'
      + '</div>';
    /* P1-j：提交候选行动（先 propose 校验，通过后才 apply 限跳失效；安全 DOM/esc，无内联事件） */
    var curNode = null;
    try{
      if(typeof RP_PLOTRUN !== "undefined" && RP_PLOTRUN && trav && trav.plotrunId){
        var prSt = RP_PLOTRUN.load(trav.plotrunId);
        if(prSt && typeof RP_TRAVERSE.currentPlotNodeFor === "function") curNode = RP_TRAVERSE.currentPlotNodeFor(prSt);
      }
    }catch(e){ curNode = null; }
    var defEvent = (curNode && curNode.id) ? String(curNode.id) : "";
    var defActor = actors.length ? String(actors[0].id) : ((curNode && curNode.actors && curNode.actors.length)
      ? String(curNode.actors[0].id || curNode.actors[0].refId || "") : "");
    html += '<div class="pl-act-form" style="margin-top:12px">'
      + '<div class="name">提交候选行动（规则引擎校验）</div>'
      + '<div class="field"><label>行动类型 type</label>'
      + '<select id="plActType" style="width:100%;background:var(--bg2);border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:8px">'
      + '<option value="avoid_event">avoid_event（避开事件）</option>'
      + '<option value="lodge_below">lodge_below（岭下借宿暂避）</option></select></div>'
      + '<div class="field"><label>actorId（当前节点人物，或手填）</label>'
      + '<select id="plActActor" style="width:100%;background:var(--bg2);border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:8px">' + opts + '</select>'
      + '<input id="plActActorInput" value="' + esc(defActor) + '" placeholder="手填 actorId（可选，优先生效）" style="width:100%;margin-top:6px;background:var(--bg2);border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:8px"></div>'
      + '<div class="field"><label>eventId（原著事件 id）</label><input id="plActEvent" value="' + esc(defEvent) + '" placeholder="如 e707 / event-e707" style="width:100%;background:var(--bg2);border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:8px"></div>'
      + '<div class="field"><label>证据 factId（行动者已知事实）</label><input id="plActEvidence" placeholder="如 k-yiling-tiger" style="width:100%;background:var(--bg2);border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:8px"></div>'
      + '<div class="field"><label>最低置信度 confidence（0-1）</label><input id="plActConfidence" value="0.6" placeholder="如 0.6" style="width:100%;background:var(--bg2);border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:8px"></div>'
      + '<div class="field"><label>timeOk（当夜是否有空）</label>'
      + '<select id="plActTimeOk" style="width:100%;background:var(--bg2);border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:8px">'
      + '<option value="true">是（当夜有空）</option><option value="false">否（没时间）</option></select></div>'
      + '<div class="hint">先 propose 校验；证据可信度不足、没时间/忙碌、能力资源不足或角色不符会被拒绝并显示原因，状态不变；通过后 apply 才让事件及限跳下游失效（最多 2 跳 / 8 条）。</div>'
      + '<div id="plActFormMsg" class="hint" aria-live="polite"></div>'
      + '<div class="btnrow"><button class="btn" id="plActSubmit" type="button">提交候选行动</button></div>'
      + '</div>';
    html += '</div>';
    return html;
  }catch(e){
    console.warn('[fusheng]', e && e.message || e);
    return '<h2 class="sec">🌍 世界推进</h2><div class="card pl-world-section"><div class="hint">世界状态暂不可用。</div></div>';
  }
}
/* P2-b：剧情偏离报告（只读世界状态/分支，纯文本 esc；模块未加载时静默隐藏） */
function _plDivergenceReviewHTML(trav, st, events){
  try{
    var rd = (typeof RP_DIVERGENCE !== "undefined") ? RP_DIVERGENCE : null;
    if(!rd || typeof rd.buildDivergenceReport !== "function") return "";
    var report = null;
    try{ report = RP_DIVERGENCE.buildDivergenceReport(st || trav, events || [], {}); }
    catch(e){ report = null; }
    if(!report || typeof report !== "object") return "";
    var inv = Array.isArray(report.invalidatedEvents) ? report.invalidatedEvents : [];
    var risk = Array.isArray(report.atRiskEvents) ? report.atRiskEvents : [];
    var actors = Array.isArray(report.changedActors) ? report.changedActors : [];
    var next = Array.isArray(report.nextLikely) ? report.nextLikely : [];
    var totals = (report.totals && typeof report.totals === "object") ? report.totals : {};
    var changed = (typeof totals.changedEvents === "number") ? totals.changedEvents
      : ((report.summary && typeof report.summary.changedEvents === "number") ? report.summary.changedEvents : 0);
    var diverged = report.active === true || report.diverged === true || changed > 0 ||
      inv.length > 0 || risk.length > 0 || actors.length > 0 || next.length > 0;
    var html = '<h2 class="sec">🧭 剧情偏离报告</h2><div class="card pl-div-section">';
    if(!diverged){
      html += '<div class="hint pl-div-empty">尚无偏离</div></div>';
      return html;
    }
    var sumText = (report.summary && report.summary.text) ? String(report.summary.text) : "";
    if(sumText) html += '<div class="kvline pl-div-summary">' + esc(sumText) + '</div>';
    if(actors.length){
      html += '<div class="name" style="margin-top:8px">受影响人物</div>';
      for(var ai = 0; ai < actors.length && ai < 8; ai++){
        var a = actors[ai] || {};
        html += '<div class="kvline pl-div-actor"><span class="kv">' + esc(a.name || a.id || "人物") + '</span> '
          + '<span class="dim">（' + esc(a.id || "") + '）</span>';
        if(a.plan) html += '<div class="meta">计划：' + esc(a.plan) + '</div>';
        var learned = Array.isArray(a.learned) ? a.learned : [];
        if(learned.length){
          var facts = [];
          for(var li = 0; li < learned.length && li < 5; li++){
            var f = learned[li] || {};
            if(f.text) facts.push(String(f.text));
          }
          if(facts.length) html += '<div class="meta">已知：' + esc(facts.join("；")) + '</div>';
        }
        html += '</div>';
      }
    }
    if(inv.length){
      html += '<div class="name" style="margin-top:8px">被取消的原著事件</div>';
      for(var ii = 0; ii < inv.length && ii < 8; ii++){
        var ie = inv[ii] || {};
        html += '<div class="kvline pl-div-invalidated"><span class="kv">' + esc(ie.title || ie.id || "事件") + '</span> '
          + '<span class="dim">（' + esc(ie.id || "") + ' · 深度 ' + esc(String(ie.depth == null ? 0 : ie.depth)) + '）</span>'
          + (ie.reason ? '<div class="meta">' + esc(ie.reason) + '</div>' : '') + '</div>';
      }
    }
    if(risk.length){
      html += '<div class="name" style="margin-top:8px">正在动摇的原著事件</div>';
      for(var ri = 0; ri < risk.length && ri < 8; ri++){
        var re = risk[ri] || {};
        html += '<div class="kvline pl-div-atrisk"><span class="kv">' + esc(re.title || re.id || "事件") + '</span> '
          + '<span class="dim">（' + esc(re.id || "") + '）</span>'
          + (re.reason ? '<div class="meta">' + esc(re.reason) + '</div>' : '') + '</div>';
      }
    }
    if(next.length){
      html += '<div class="name" style="margin-top:8px">接下来可能发生</div>';
      for(var ni = 0; ni < next.length && ni < 3; ni++){
        var ne = next[ni] || {};
        html += '<div class="kvline pl-div-next"><span class="kv">' + esc(ne.title || ne.id || "事件") + '</span> '
          + '<span class="dim">（' + esc(ne.id || "") + '）</span>'
          + (ne.reason ? '<div class="meta">' + esc(ne.reason) + '</div>' : '') + '</div>';
      }
    }
    if(report.truncated) html += '<div class="meta pl-div-truncated">已截断显示，仅列最相关条目。</div>';
    html += '</div>';
    return html;
  }catch(e){ return ""; }
}
window.travBranchReview = function(formMsg){
  try{
    var trav = (typeof CHAT !== "undefined" && CHAT && CHAT.travId && typeof RP_TRAVERSE !== "undefined") ? RP_TRAVERSE.get(CHAT.travId) : null;
    if(!trav || trav.mode !== "plotline"){
      if(typeof rpToast === "function") rpToast("仅原著线会话可查看「我改变了什么」");
      return;
    }
    window.__plReviewOpen = true;
    __backAction = ()=>window.travBranchBack();
    try{ document.body.classList.remove("chatmode", "immersive"); }catch(e){}
    if(typeof titleEl !== "undefined" && titleEl){ titleEl.innerHTML = "🧩 我改变了什么"; }
    if(typeof subEl !== "undefined" && subEl) subEl.textContent = trav.worldName || "走原著线";
    var pb = (typeof RP_PLOTBRANCH !== "undefined") ? RP_PLOTBRANCH : null;
    var st = (typeof RP_TRAVERSE.syncPlotBranch === "function") ? RP_TRAVERSE.syncPlotBranch(trav) : null;
    var sum = (pb && st) ? pb.branchSummary(st) : {active:false, stateLabel:(trav.directorMode === "canon" ? "原著" : "改命档"),
      modeLabel:(trav.directorMode === "canon" ? "原著档" : "改命档"), broken:[], invalidated:[], divergedAt:null};
    var badge = (pb && st) ? pb.toBadge(st) : (trav.directorMode === "canon" ? "原著档" : "改命档");
    var events = [];
    try{ events = (typeof RP_TRAVERSE.plotEventsFor === "function") ? (RP_TRAVERSE.plotEventsFor(st || trav) || []) : []; }catch(e){ events = []; }
    var evLabel = {};
    for(var ei = 0; ei < events.length; ei++){
      var ev = events[ei];
      if(ev && ev.id) evLabel[ev.id] = ev.title || ev.label || ev.name || ev.id;
    }
    var b = st && st.branch ? st.branch : null;
    var anchors = (b && Array.isArray(b.brokenAnchors)) ? b.brokenAnchors : [];
    var kindNames = {actor_dead:"角色死亡", actor_missing:"角色失踪", event_prevented:"事件被阻止", object_destroyed:"关键物被毁", anchor_broken:"关键锚断裂"};
    var html = '<button class="back" id="plBranchBackBtn">' + icon("back") + ' 返回聊天</button>';
    html += '<h2 class="sec">🧩 我改变了什么 <span class="badge">' + _pbSafeEsc(badge) + '</span></h2>';
    html += '<div class="card"><div class="kvline"><span class="kv">当前档位</span> ' + _pbSafeEsc(sum.modeLabel || "改命档")
      + ' <span class="dim">· 分支状态：' + _pbSafeEsc(sum.stateLabel || badge) + '</span></div>';
    if(sum.active){
      if(sum.divergedAt) html += '<div class="kvline"><span class="kv">分岔时间</span> ' + _pbSafeEsc(sum.divergedAt) + '</div>';
      html += '<div class="hint">原著在此分岔：后续按当前世界状态与人物目标推进；原著后续事件不再自动发生，不得复活/假装没发生已死角色。</div>';
    } else {
      html += '<div class="name" style="font-size:calc(16px * var(--fs));margin-top:6px">尚未改写关键因果</div>';
      html += '<div class="kv" style="margin-top:6px">' + _pbSafeEsc(
        (sum.modeLabel === "原著档")
          ? "当前为原著档：关键锚点受世界逻辑保护，沿原著因果走。若要在关键处改写，请显式切换到改命档（不会自动改档）。"
          : "当前为改命档（默认）：可在关键处改写；一旦记录关键断点，原著在此分岔，后续按当前世界状态推进。") + '</div>';
    }
    html += '</div>';
    if(sum.active){
      html += '<h2 class="sec">已断因果（' + (anchors.length || 0) + '）</h2><div class="card">';
      if(anchors.length){
        for(var ai = 0; ai < anchors.length; ai++){
          var a = anchors[ai] || {};
          html += '<div class="kvline"><span class="kv">' + _pbSafeEsc(kindNames[a.kind] || a.kind || "断点") + '</span> '
            + _pbSafeEsc(a.refId || "") + (a.label ? ' <span class="dim">· ' + _pbSafeEsc(a.label) + '</span>' : "") + '</div>';
        }
      } else html += '<div class="meta">（无）</div>';
      html += '</div>';
      html += '<h2 class="sec">已失效原著事件（' + ((sum.invalidated || []).length) + '）</h2><div class="card">';
      if(sum.invalidated && sum.invalidated.length){
        for(var ii = 0; ii < sum.invalidated.length; ii++){
          var id = sum.invalidated[ii];
          html += '<div class="kvline"><span class="kv">' + _pbSafeEsc(id) + '</span>'
            + (evLabel[id] ? ' <span class="dim">· ' + _pbSafeEsc(evLabel[id]) + '</span>' : "") + '</div>';
        }
      } else html += '<div class="meta">（无）</div>';
      html += '</div>';
      html += '<div class="hint">当前分支状态：已进入分支线，不再承诺原著结局；可继续按当前世界状态推进，或记录新的关键改写。</div>';
    }
    html += _plWorldTickReviewHTML(trav);
    html += _plDivergenceReviewHTML(trav, st, events);
    var rippleBrief = _plRippleBriefFor(st || trav, trav, events);
    var rippleCues = rippleBrief.cues || [];
    PL_RIPPLE_CTX = {cues:rippleCues, brief:rippleBrief, events:events, travId:trav.id || "", currentIdx:-1};
    html += '<h2 class="sec">🎭 命运扰动 · 幕间</h2><div class="card pl-ripple-section">';
    if(!rippleBrief.active || !rippleCues.length){
      if(!sum.active) html += '<div class="hint pl-ripple-empty">分支未触发：尚未改写关键因果，命运扰动幕间暂未触发。</div>';
      else html += '<div class="hint pl-ripple-empty">分支已触发，但暂无失效/被改写事件可呈幕间余波。</div>';
    } else {
      html += '<div class="hint pl-ripple-lead">以下是旅人不在场时发生的命运扰动余波；一次分支默认提示第 1 段，可按序查看 1–3 段。</div>';
      for(var ri = 0; ri < rippleCues.length; ri++){
        var rc = rippleCues[ri] || {};
        html += '<div class="pl-ripple-cue" data-ripple-idx="' + String(ri) + '">';
        html += '<div class="name pl-ripple-cue-title">' + _pbSafeEsc(rc.title || rc.eventId || "未名余波") + '</div>';
        html += '<div class="meta pl-ripple-cue-reason">' + _pbSafeEsc(rc.reason || "原著因果已被改写") + '</div>';
        if(rc.label) html += '<div class="meta"><span class="dim">改写来源：' + _pbSafeEsc(rc.label) + '</span></div>';
        html += '<div class="btnrow"><button class="btn ghost pl-ripple-btn" id="plRippleCueBtn' + ri + '" type="button">▶ 查看幕间</button></div>';
        html += '</div>';
      }
      if(rippleBrief.note) html += '<div class="meta pl-ripple-note">' + _pbSafeEsc(rippleBrief.note) + '</div>';
    }
    html += '</div>';
    if(sum.modeLabel === "原著档" && !sum.active){
      html += '<div class="card"><div class="btnrow"><button class="btn" id="plBranchSwitchBtn">显式切换到改命档</button></div></div>';
    }
    var kinds = (pb && pb.BREAK_KINDS) ? pb.BREAK_KINDS : ["actor_dead","actor_missing","event_prevented","object_destroyed","anchor_broken"];
    var opts = "";
    for(var ki = 0; ki < kinds.length; ki++){
      var kk = kinds[ki];
      opts += '<option value="' + _pbSafeEsc(kk) + '">' + _pbSafeEsc(kindNames[kk] || kk) + '</option>';
    }
    html += '<h2 class="sec">记录改写</h2><div class="card">'
      + '<div class="field"><label>类型</label><select id="plBranchKind" style="width:100%;background:var(--bg2);border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:8px">' + opts + '</select></div>'
      + '<div class="field"><label>对象 / 事件 refId（必填）</label><input id="plBranchRefId" placeholder="如 actor-主角A 或 event-e1" style="width:100%;background:var(--bg2);border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:8px"></div>'
      + '<div class="field"><label>简述 label（可选）</label><input id="plBranchLabel" placeholder="如 张三身亡" style="width:100%;background:var(--bg2);border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:8px"></div>'
      + '<div class="field"><label>关联事件 IDs（可选，逗号分隔）</label><input id="plBranchEventIds" placeholder="如 event-e1,event-e2" style="width:100%;background:var(--bg2);border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:8px"></div>'
      + '<div class="hint">手动记录不依赖模型：记录断点后会传播失效下游事件并触发分支提示。原著档下不会静默改档。</div>'
      + '<div id="plBranchFormMsg" class="hint" style="color:var(--danger,#c8503c)">' + _pbSafeEsc(formMsg || "") + '</div>'
      + '<div class="btnrow"><button class="btn primary" id="plBranchSubmit">记录改写</button></div>'
      + '</div><div id="plRippleOverlay" class="tl-overlay pl-ripple-overlay" role="dialog" aria-modal="true" aria-label="命运扰动 · 幕间" data-mark="旅人此刻不在场 · 幕间旁观" style="display:none"></div><div style="height:40px"></div>';
    var v = document.getElementById("view");
    if(v) v.innerHTML = html;
    _pbBindClick("plBranchBackBtn", function(){ window.travBranchBack(); });
    _pbBindClick("plBranchSwitchBtn", function(){ window.travBranchSwitchRewrite(); });
    _pbBindClick("plBranchSubmit", function(){ window.travBranchRecordSubmit(); });
    _pbBindClick("plKnowSubmit", function(){ window.travWorldKnowledgeSubmit(); });
    _pbBindClick("plActSubmit", function(){ window.travWorldActionSubmit(); });
    _pbBindClick("plWorldAdvance1", function(){ window.travWorldTickAdvance(1); });
    _pbBindClick("plWorldAdvance3", function(){ window.travWorldTickAdvance(3); });
    for(var rbi = 0; rbi < rippleCues.length; rbi++){
      (function(idx){
        _pbBindClick("plRippleCueBtn" + idx, function(){
          if(typeof window.plRippleOpenAt === "function") window.plRippleOpenAt(idx);
        });
      })(rbi);
    }
    try{ window.scrollTo(0, 0); }catch(e){}
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
};
window.travBranchRecordSubmit = function(){
  try{
    var trav = (typeof CHAT !== "undefined" && CHAT && CHAT.travId && typeof RP_TRAVERSE !== "undefined") ? RP_TRAVERSE.get(CHAT.travId) : null;
    if(!trav){ if(typeof rpToast === "function") rpToast("会话不存在"); return; }
    var kindEl = document.getElementById("plBranchKind");
    var refEl = document.getElementById("plBranchRefId");
    var labelEl = document.getElementById("plBranchLabel");
    var idsEl = document.getElementById("plBranchEventIds");
    var ids = String((idsEl && idsEl.value) || "").split(/[,，\s]+/).map(function(x){ return x.trim(); }).filter(Boolean);
    var payload = { kind: kindEl ? kindEl.value : "", refId: refEl ? refEl.value : "",
      label: labelEl ? labelEl.value : "", eventIds: ids };
    var res = (typeof RP_TRAVERSE.recordBranchBreak === "function")
      ? RP_TRAVERSE.recordBranchBreak(trav, payload)
      : {ok:false, reason:"unavailable", errors:["分支模块未就绪"]};
    if(!res || !res.ok){
      var msg = (res && res.reason === "canon_forbidden")
        ? (res.message || "当前为原著档，记录改写需先切换到改命档（不会自动改档）")
        : (((res && res.errors && res.errors.join("；")) || "记录失败"));
      try{ if(typeof rpToast === "function") rpToast(msg); }catch(e){}
      window.travBranchReview(msg);
      return;
    }
    try{ plotlineBranchEnsureNotice(trav, {render:false}); }catch(e){}
    try{ if(typeof rpToast === "function") rpToast(res.duplicates && !res.recorded ? "该改写已记录" : "已记录改写，原著在此分岔"); }catch(e){}
    window.travBranchReview();
  }catch(e){
    console.warn('[fusheng]', e && e.message || e);
    try{ if(typeof rpToast === "function") rpToast("记录失败：" + (e && e.message || e)); }catch(e2){}
  }
};
/* P1-g：世界推进刷新/手动推进/手动记录知识（全部安全 DOM/esc，无内联事件） */
window.__plWorldTickRefresh = function(){
  try{
    if(window.__plReviewOpen && typeof window.travBranchReview === "function") window.travBranchReview();
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
};
function _plWorldCurTrav(){
  try{
    return (typeof CHAT !== "undefined" && CHAT && CHAT.travId && typeof RP_TRAVERSE !== "undefined")
      ? RP_TRAVERSE.get(CHAT.travId) : null;
  }catch(e){ return null; }
}
function _plWorldFormMsg(msg){
  try{
    var el = (typeof document !== "undefined" && document && document.getElementById) ? document.getElementById("plWorldFormMsg") : null;
    if(el) el.textContent = String(msg || "");
  }catch(e){}
}
function _plActFormMsg(msg){
  try{
    var el = (typeof document !== "undefined" && document && document.getElementById) ? document.getElementById("plActFormMsg") : null;
    if(el) el.textContent = String(msg || "");
  }catch(e){}
}
window.travWorldTickAdvance = function(days){
  try{
    var trav = _plWorldCurTrav();
    if(!trav || trav.mode !== "plotline"){
      if(typeof rpToast === "function") rpToast("仅原著线会话可推进世界");
      return null;
    }
    if(typeof RP_TRAVERSE === "undefined" || typeof RP_TRAVERSE.advanceWorldTick !== "function"){
      _plWorldFormMsg("世界推进模块未就绪");
      return null;
    }
    var n = Number(days);
    if(!isFinite(n) || n < 0) n = 1;
    var res = RP_TRAVERSE.advanceWorldTick(trav, n);
    if(!res || !res.ok){
      var err = (res && res.error) || "推进失败";
      _plWorldFormMsg("推进失败：" + err);
      if(typeof rpToast === "function") rpToast("世界推进失败：" + err);
      return res;
    }
    var day = (res.world && res.world.clock && res.world.clock.day) || 0;
    try{ if(typeof rpToast === "function") rpToast("世界推进到第 " + day + " 天"); }catch(e){}
    window.travBranchReview();
    return res;
  }catch(e){
    console.warn('[fusheng]', e && e.message || e);
    _plWorldFormMsg("推进失败：" + (e && e.message || e));
    return null;
  }
};
window.travWorldKnowledgeSubmit = function(){
  try{
    var trav = _plWorldCurTrav();
    if(!trav || trav.mode !== "plotline"){
      if(typeof rpToast === "function") rpToast("仅原著线会话可记录知识");
      return null;
    }
    var actorSel = (typeof document !== "undefined" && document.getElementById) ? document.getElementById("plKnowActor") : null;
    var actorInp = (typeof document !== "undefined" && document.getElementById) ? document.getElementById("plKnowActorInput") : null;
    var factEl = (typeof document !== "undefined" && document.getElementById) ? document.getElementById("plKnowFactId") : null;
    var textEl = (typeof document !== "undefined" && document.getElementById) ? document.getElementById("plKnowText") : null;
    var tagsEl = (typeof document !== "undefined" && document.getElementById) ? document.getElementById("plKnowTags") : null;
    var actorId = String((actorInp && actorInp.value) || "").trim() || String((actorSel && actorSel.value) || "").trim();
    var text = String((textEl && textEl.value) || "").trim();
    if(!actorId){ _plWorldFormMsg("请选择或填写 actorId"); return null; }
    if(!text){ _plWorldFormMsg("请填写知识内容 text"); return null; }
    var tags = String((tagsEl && tagsEl.value) || "").split(/[,，;；\s]+/).map(function(x){ return x.trim(); }).filter(Boolean);
    var entry = {
      actorId: actorId,
      factId: String((factEl && factEl.value) || "").trim(),
      text: text,
      tags: tags,
      source: "traveler"
    };
    if(typeof RP_TRAVERSE === "undefined" || typeof RP_TRAVERSE.addPlotKnowledge !== "function"){
      _plWorldFormMsg("世界推进模块未就绪");
      return null;
    }
    var res = RP_TRAVERSE.addPlotKnowledge(trav, [entry], {});
    if(!res || !res.ok){
      var err = (res && res.error) || "记录失败";
      _plWorldFormMsg("记录失败：" + err);
      if(typeof rpToast === "function") rpToast("记录知识失败：" + err);
      return res;
    }
    _plWorldFormMsg("");
    try{ if(typeof rpToast === "function") rpToast(res.applied ? ("已记录知识（仅写入 " + actorId + "）并推进世界") : "知识已存在（未重复写入）"); }catch(e){}
    window.travBranchReview();
    return res;
  }catch(e){
    console.warn('[fusheng]', e && e.message || e);
    _plWorldFormMsg("记录失败：" + (e && e.message || e));
    return null;
  }
};
/* P1-j：手动提交候选行动：propose 显示拒绝原因；通过后 apply 落地并刷新。 */
window.travWorldActionSubmit = function(){
  try{
    var trav = _plWorldCurTrav();
    if(!trav || trav.mode !== "plotline"){
      if(typeof rpToast === "function") rpToast("仅原著线会话可提交候选行动");
      return null;
    }
    function el(id){ try{ return (typeof document !== "undefined" && document && document.getElementById) ? document.getElementById(id) : null; }catch(e){ return null; } }
    var typeEl = el("plActType");
    var actorSel = el("plActActor");
    var actorInp = el("plActActorInput");
    var eventEl = el("plActEvent");
    var evidEl = el("plActEvidence");
    var confEl = el("plActConfidence");
    var timeEl = el("plActTimeOk");
    var type = String((typeEl && typeEl.value) || "avoid_event").trim() || "avoid_event";
    var actorId = String((actorInp && actorInp.value) || "").trim() || String((actorSel && actorSel.value) || "").trim();
    var eventId = String((eventEl && eventEl.value) || "").trim();
    var factId = String((evidEl && evidEl.value) || "").trim();
    var confRaw = String((confEl && confEl.value) || "").trim();
    var confNum = confRaw === "" ? 0.6 : Number(confRaw);
    if(!isFinite(confNum)) confNum = 0.6;
    confNum = Math.max(0, Math.min(1, confNum));
    var timeVal = (timeEl && typeof timeEl.checked === "boolean")
      ? (timeEl.checked ? "true" : (String((timeEl && timeEl.value) || "") === "true" ? "true" : "false"))
      : String((timeEl && timeEl.value) || "true");
    var timeOk = !(timeVal === "false" || timeVal === "0" || timeVal === "否");
    if(!actorId){ _plActFormMsg("请选择或填写 actorId"); return null; }
    if(!eventId){ _plActFormMsg("请填写 eventId"); return null; }
    var requires = { minConfidence: confNum };
    if(factId) requires.factId = factId;
    var action = { type: type, actorId: actorId, eventId: eventId, requires: requires, timeOk: timeOk };
    /* P1-o：手动候选也走统一入口 applyPlotActionCandidate（内部 normalize→proposePlotAction→applyPlotAction），
     * 日志来源记 manual，拒绝原因与模型/judge/兜底同一结构。 */
    if(typeof RP_TRAVERSE === "undefined"
       || (typeof RP_TRAVERSE.applyPlotActionCandidate !== "function"
           && (typeof RP_TRAVERSE.proposePlotAction !== "function" || typeof RP_TRAVERSE.applyPlotAction !== "function"))){
      _plActFormMsg("规则行动校验模块未就绪");
      return null;
    }
    if(typeof RP_TRAVERSE.applyPlotActionCandidate === "function"){
      var cres = RP_TRAVERSE.applyPlotActionCandidate(trav, action, { source: "manual" }, {});
      if(!cres || !cres.accepted){
        var cvs = (cres && cres.violations) || [];
        var cmsgs = (cres && cres.messages && cres.messages.length) ? cres.messages
          : cvs.map(function(v){ return String((v && (v.message || v.code)) || "拒绝"); });
        if(!cmsgs.length) cmsgs = ["行动未通过规则校验"];
        var rcode = (cres && cres.reasonCode) ? ("[" + cres.reasonCode + "] ") : "";
        try{ window.travBranchReview(); }catch(e){}
        _plActFormMsg("行动被拒绝：" + rcode + cmsgs.join("；"));
        try{ if(typeof rpToast === "function") rpToast("候选行动被拒绝：" + cmsgs[0]); }catch(e){}
        return cres || { ok:false, accepted:false, applied:false, duplicate:false,
          stage:"propose", violations:cvs, messages:cmsgs };
      }
      _plActFormMsg("");
      try{ if(typeof rpToast === "function") rpToast(cres.duplicate ? "候选行动已应用（未重复记录）" : "候选行动已通过规则校验并应用"); }catch(e){}
      window.travBranchReview();
      return cres;
    }
    var prop = RP_TRAVERSE.proposePlotAction(trav, action, {});
    if(!prop || !prop.accepted){
      var vs = (prop && prop.violations) || [];
      var msgs = (prop && prop.messages && prop.messages.length) ? prop.messages
        : vs.map(function(v){ return String((v && (v.message || v.code)) || "拒绝"); });
      if(!msgs.length) msgs = ["行动未通过规则校验"];
      _plActFormMsg("行动被拒绝：" + msgs.join("；"));
      try{ if(typeof rpToast === "function") rpToast("候选行动被拒绝：" + msgs[0]); }catch(e){}
      return { ok:false, accepted:false, applied:false, stage:"propose", violations:vs, messages:msgs };
    }
    var app = RP_TRAVERSE.applyPlotAction(trav, action, {});
    if(!app || !app.accepted){
      var vs2 = (app && app.violations) || [];
      var msgs2 = (app && app.messages && app.messages.length) ? app.messages
        : vs2.map(function(v){ return String((v && (v.message || v.code)) || "拒绝"); });
      if(!msgs2.length) msgs2 = ["行动应用失败"];
      _plActFormMsg("行动被拒绝：" + msgs2.join("；"));
      try{ if(typeof rpToast === "function") rpToast("候选行动被拒绝：" + msgs2[0]); }catch(e){}
      return { ok:false, accepted:false, applied:false, stage:"apply", violations:vs2, messages:msgs2 };
    }
    _plActFormMsg("");
    try{ if(typeof rpToast === "function") rpToast(app.duplicate ? "候选行动已应用（未重复记录）" : "候选行动已通过规则校验并应用"); }catch(e){}
    window.travBranchReview();
    return app;
  }catch(e){
    console.warn('[fusheng]', e && e.message || e);
    _plActFormMsg("提交失败：" + (e && e.message || e));
    return null;
  }
};

/* ---------- 结构化记忆槽（RP_MEMORYSLOTS）档案页面板 ---------- */
function memorySlotsPanelHTML(){
  return `<h2 class="sec">🧠 结构化记忆槽</h2><div class="card" id="memorySlotsPanel">`
    + `<div class="meta" id="memorySlotsMeta">四个槽位只做本地摘要；为空时不注入 prompt</div>`
    + `<div class="field"><label for="msRelationship">关系</label><textarea id="msRelationship" rows="2" placeholder="例如：与某人相识、彼此试探"></textarea></div>`
    + `<div class="field"><label for="msGoal">目标</label><textarea id="msGoal" rows="2" placeholder="当前最主要的目标"></textarea></div>`
    + `<div class="field"><label for="msSecret">秘密</label><textarea id="msSecret" rows="2" placeholder="尚未公开、只有本人知道的事"></textarea></div>`
    + `<div class="field"><label for="msState">当前状态</label><textarea id="msState" rows="2" placeholder="此刻处境/情绪/地点"></textarea></div>`
    + `<div class="btnrow" style="margin-top:8px"><button class="btn" id="msSave" type="button">保存记忆槽</button></div>`
    + `<div class="hint" id="msMsg">只写摘要，不写原文长篇；槽位注入优先级高于零散记忆。空槽位不会产生 prompt 段。</div></div>`;
}
function memorySlotsPanelBind(runId, nm){
  const btn = document.getElementById("msSave");
  if(!btn) return;
  const sc = (typeof RP_MEMORYSLOTS !== "undefined") ? RP_MEMORYSLOTS.scopeKey(runId, nm) : "";
  const fill = ()=>{
    if(!sc || typeof RP_MEMORYSLOTS === "undefined") return;
    let s = null;
    try{ s = RP_MEMORYSLOTS.load(sc); }catch(e){ s = null; }
    if(!s) return;
    ["relationship","goal","secret","state"].forEach(k=>{
      const el = document.getElementById("ms" + k.charAt(0).toUpperCase() + k.slice(1));
      if(el) el.value = s[k] || "";
    });
    const meta = document.getElementById("memorySlotsMeta");
    if(meta) meta.textContent = "当前 scope：" + String(sc).replace(/^nd_rp_memoryslots_v1::/, "") + "（本地）";
  };
  fill();
  btn.addEventListener("click", ()=>{
    const msg = document.getElementById("msMsg");
    if(typeof RP_MEMORYSLOTS === "undefined"){ if(msg) msg.textContent = "记忆槽模块未加载"; return; }
    const patch = {
      relationship: (document.getElementById("msRelationship") || {}).value || "",
      goal: (document.getElementById("msGoal") || {}).value || "",
      secret: (document.getElementById("msSecret") || {}).value || "",
      state: (document.getElementById("msState") || {}).value || ""
    };
    try{
      RP_MEMORYSLOTS.save(sc, patch);
      if(typeof rpToast === "function") rpToast("记忆槽已保存");
      if(msg) msg.textContent = "已保存；下次生成只注入非空槽位。";
    }catch(e){ if(msg) msg.textContent = "保存失败：" + (e && e.message || e); }
  });
}

/* ---------- 图像包/角色定妆（RP_IMAGEPACK）档案页面板 ---------- */
function imagePackPanelHTML(){
  return `<h2 class="sec">🖼 图像包 · 角色定妆</h2><div class="card" id="imagePackPanel">`
    + `<div class="meta" id="ipMeta">图像编号永不复用；定妆外观会自动带入生图 prompt</div>`
    + `<div class="field"><label for="ipAliases">别名（逗号分隔）</label><input type="text" id="ipAliases" placeholder="例如：小名、别称"></div>`
    + `<div class="field"><label for="ipOutfit">固定外观 / 服饰</label><textarea id="ipOutfit" rows="3" placeholder="例如：月白衫、素色裙、簪白玉兰簪；不可改的胎记/发色"></textarea></div>`
    + `<div class="field"><label for="ipRef">参考图（可选，图片引用或 URL）</label><input type="text" id="ipRef" placeholder="blobstore://... 或 https://..."></div>`
    + `<div class="btnrow" style="margin-top:8px"><button class="btn" id="ipSave" type="button">保存定妆</button></div>`
    + `<div class="hint" id="ipMsg">只做本地提示词约束与编号追溯，不带图训练、不联网。保存后生图时按角色名/别名自动匹配。</div></div>`;
}
function imagePackPanelBind(runId, nm){
  const btn = document.getElementById("ipSave");
  if(!btn) return;
  const key = (typeof RP_IMAGEPACK !== "undefined") ? RP_IMAGEPACK.designKey(runId, nm) : "";
  const fill = ()=>{
    if(!key || typeof RP_IMAGEPACK === "undefined") return;
    let d = null; try{ d = RP_IMAGEPACK.getDesign(key); }catch(e){ d = null; }
    if(d){
      const al = document.getElementById("ipAliases"); if(al) al.value = (d.aliases || []).join("，");
      const of = document.getElementById("ipOutfit"); if(of) of.value = d.outfit || "";
      const rf = document.getElementById("ipRef"); if(rf) rf.value = d.refImg || "";
    }
    const meta = document.getElementById("ipMeta");
    if(meta){
      let n = 0, last = "";
      try{ const l = RP_IMAGEPACK.list(); n = l.length; last = n ? l[l.length - 1].id : ""; }catch(e){}
      meta.textContent = "已登记图像：" + n + " 张" + (last ? " · 最新 " + last : "") + "；编号永不复用";
    }
  };
  fill();
  btn.addEventListener("click", ()=>{
    const msg = document.getElementById("ipMsg");
    if(typeof RP_IMAGEPACK === "undefined"){ if(msg) msg.textContent = "图像包模块未加载"; return; }
    const aliases = (document.getElementById("ipAliases") || {}).value || "";
    const outfit = (document.getElementById("ipOutfit") || {}).value || "";
    const refImg = (document.getElementById("ipRef") || {}).value || "";
    try{
      RP_IMAGEPACK.setDesign(key, { aliases: aliases, outfit: outfit, refImg: refImg });
      if(msg) msg.textContent = "定妆已保存；之后该角色生图会追加固定外观约束。";
      if(typeof rpToast === "function") rpToast("角色定妆已保存");
    }catch(e){ if(msg) msg.textContent = "保存失败：" + (e && e.message || e); }
  });
}

/* ---------- 本地提示词组件库（RP_COMPONENTS）档案页面板 ---------- */
function componentsPanelHTML(){
  return `<h2 class="sec">🧩 提示词组件</h2><div class="card" id="componentsPanel">`
    + `<div class="meta" id="pcMeta">按当前角色/聊天勾选；未勾选不注入 prompt</div>`
    + `<div id="pcList"></div>`
    + `<div class="field" style="margin-top:8px"><label for="pcTitle">新组件标题（可选）</label><input type="text" id="pcTitle" placeholder="例如：克制的古风"></div>`
    + `<div class="field"><label for="pcCat">分类</label><select id="pcCat"><option value="前置">前置</option><option value="后置">后置</option><option value="文风">文风</option><option value="格式">格式</option><option value="分区">分区</option><option value="其他">其他</option></select></div>`
    + `<div class="field"><label for="pcText">组件正文</label><textarea id="pcText" rows="3" placeholder="只写规则/文风/格式要求，不写剧情正文"></textarea></div>`
    + `<div class="btnrow" style="margin-top:8px"><button class="btn" id="pcAdd" type="button">添加组件</button></div>`
    + `<div class="hint" id="pcMsg">全部本地保存；按 scope 勾选，不会自动加入其它聊天。</div></div>`;
}
function componentsPanelBind(runId, nm){
  if(typeof RP_COMPONENTS === "undefined"){
    const m0 = document.getElementById("pcMeta"); if(m0) m0.textContent = "提示词组件模块未加载";
    return;
  }
  const scope = RP_COMPONENTS.scopeKey(runId, nm);
  const listEl = document.getElementById("pcList");
  const msgEl = document.getElementById("pcMsg");
  const render = ()=>{
    if(!listEl) return;
    listEl.textContent = "";
    let items = [], sel = [];
    try{ items = RP_COMPONENTS.loadLib(); sel = RP_COMPONENTS.getSelection(scope); }catch(e){}
    items.forEach(it=>{
      const row = document.createElement("label");
      row.style.cssText = "display:flex;gap:8px;align-items:flex-start;padding:5px 0;font-size:calc(13px * var(--fs))";
      const cb = document.createElement("input");
      cb.type = "checkbox"; cb.checked = sel.indexOf(it.id) >= 0; cb.dataset.itemId = it.id;
      const txt = document.createElement("span");
      txt.textContent = "[" + it.category + "] " + it.title + " — " + it.text.slice(0, 80) + (it.text.length > 80 ? "…" : "");
      row.appendChild(cb); row.appendChild(txt);
      if(!it.builtin){
        const del = document.createElement("button");
        del.type = "button"; del.textContent = "删"; del.className = "btn ghost";
        del.style.cssText = "margin-left:auto;padding:2px 6px;font-size:11px";
        del.addEventListener("click", (e)=>{ e.preventDefault(); RP_COMPONENTS.removeItem(it.id); const next = RP_COMPONENTS.getSelection(scope).filter(x=>x!==it.id); RP_COMPONENTS.setSelection(scope,next); render(); });
        row.appendChild(del);
      }
      cb.addEventListener("change", ()=>{
        let cur = RP_COMPONENTS.getSelection(scope);
        if(cb.checked){ if(cur.indexOf(it.id) < 0) cur.push(it.id); }
        else cur = cur.filter(x => x !== it.id);
        RP_COMPONENTS.setSelection(scope, cur);
        if(msgEl) msgEl.textContent = "已更新选择；空选择不会产生 prompt 段。";
      });
      listEl.appendChild(row);
    });
    if(!items.length) listEl.textContent = "暂无组件";
  };
  render();
  const add = document.getElementById("pcAdd");
  if(add && !add.dataset.bound){
    add.dataset.bound = "1";
    add.addEventListener("click", ()=>{
      const title = (document.getElementById("pcTitle") || {}).value || "";
      const category = (document.getElementById("pcCat") || {}).value || "其他";
      const text = (document.getElementById("pcText") || {}).value || "";
      if(!title.trim() || !text.trim()){ if(msgEl) msgEl.textContent = "标题和正文都要填。"; return; }
      const n = RP_COMPONENTS.addItem({ title: title, category: category, text: text });
      if(n){ if(msgEl) msgEl.textContent = "已添加：" + n.title; const t = document.getElementById("pcTitle"); if(t) t.value = ""; const tx = document.getElementById("pcText"); if(tx) tx.value = ""; render(); }
    });
  }
}

/* ---------- 舞台存档 schema（RP_STAGE_STATE）档案页面板 ---------- */
function stageStatePanelHTML(){
  return `<h2 class="sec">🗂 舞台存档</h2><div class="card" id="stageStatePanel">`
    + `<div class="meta" id="ssMeta">带版本的可校验状态 JSON：记忆槽 / 定妆 / 组件选择</div>`
    + `<div class="field"><label for="ssText">状态 JSON</label><textarea id="ssText" rows="6" placeholder="点「导出」生成，或粘贴后导入"></textarea></div>`
    + `<div class="btnrow" style="margin-top:8px"><button class="btn" id="ssExport" type="button">导出本地状态</button><button class="btn ghost" id="ssImport" type="button">导入本地状态</button></div>`
    + `<div class="hint" id="ssMsg">只导入白名单字段；不执行远程内容，不替代备份 zip。导入后覆盖当前 scope 的记忆槽/定妆/组件选择。</div></div>`;
}
function stageStatePanelBind(runId, nm){
  if(typeof RP_STAGE_STATE === "undefined"){
    const m0 = document.getElementById("ssMeta"); if(m0) m0.textContent = "舞台存档模块未加载";
    return;
  }
  const msg = document.getElementById("ssMsg");
  const ta = document.getElementById("ssText");
  const scopeMs = (typeof RP_MEMORYSLOTS !== "undefined") ? RP_MEMORYSLOTS.scopeKey(runId, nm) : "";
  const designKey = (typeof RP_IMAGEPACK !== "undefined") ? RP_IMAGEPACK.designKey(runId, nm) : "";
  const scopeCp = (typeof RP_COMPONENTS !== "undefined") ? RP_COMPONENTS.scopeKey(runId, nm) : "";
  const ex = document.getElementById("ssExport");
  if(ex && !ex.dataset.bound){
    ex.dataset.bound = "1";
    ex.addEventListener("click", ()=>{
      try{
        const payload = { runId: runId, name: nm,
          memorySlots: (typeof RP_MEMORYSLOTS !== "undefined") ? RP_MEMORYSLOTS.load(scopeMs) : {},
          characterDesign: (typeof RP_IMAGEPACK !== "undefined") ? RP_IMAGEPACK.getDesign(designKey) : {},
          components: (typeof RP_COMPONENTS !== "undefined") ? RP_COMPONENTS.getSelection(scopeCp) : [] };
        const st = RP_STAGE_STATE.build(payload);
        if(ta) ta.value = RP_STAGE_STATE.serialize(st);
        const sum = RP_STAGE_STATE.summary(st);
        if(msg) msg.textContent = "已导出：" + st.runId + " / " + st.name + "；记忆槽 " + sum.memoryFilled + " 项，组件 " + sum.components + " 个";
      }catch(e){ if(msg) msg.textContent = "导出失败：" + (e && e.message || e); }
    });
  }
  const im = document.getElementById("ssImport");
  if(im && !im.dataset.bound){
    im.dataset.bound = "1";
    im.addEventListener("click", ()=>{
      try{
        const r = RP_STAGE_STATE.parse((ta && ta.value) || "");
        if(!r.ok){ if(msg) msg.textContent = "导入失败：" + r.error; return; }
        const st = r.state;
        if(typeof RP_MEMORYSLOTS !== "undefined") RP_MEMORYSLOTS.save(scopeMs, st.memorySlots || {});
        if(typeof RP_IMAGEPACK !== "undefined") RP_IMAGEPACK.setDesign(designKey, st.characterDesign || {});
        if(typeof RP_COMPONENTS !== "undefined") RP_COMPONENTS.setSelection(scopeCp, st.components || []);
        if(msg) msg.textContent = "已导入当前 scope 的记忆槽/定妆/组件选择。";
        if(typeof rpToast === "function") rpToast("舞台存档已导入");
      }catch(e){ if(msg) msg.textContent = "导入失败：" + (e && e.message || e); }
    });
  }
}
