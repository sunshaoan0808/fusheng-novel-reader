/* 浮生 · app 分段 19：v42 界面层——聊天「人」的呈现（立绘背景、头像名牌、旁白/对白分排）、AI 提笔等待态
 * v42 新增（非迁移）。只提供渲染辅助函数，由 renderChat / twStart / paintChatBg 等在运行期调用；
 * 本文件载入期不调用任何其它分段里的东西（见 js/INDEX.md 加载规则）。 */

/* ---------- 角色画像 ---------- */
/* 角色的画像：卡自带 img/avatar（导入卡、写卡）优先，否则查内置 CHARIMG。
   own=卡自带（多为头像式构图，可直接裁成小头像）。 */
function charPortrait(runId, name){
  let card = null;
  try{ if(typeof RP !== "undefined" && RP.findCard) card = RP.findCard(runId, name); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  const own = card && (card.img || card.avatar);
  if(own) return {url: String(own), own: true};
  let novel = (card && card.novel) || "";
  try{
    if(!novel){ const r = (INDEX || []).find(x => x.run_id === runId); if(r) novel = r.novel; }
    if(!novel){ const c = (allChars() || []).find(x => x.name === name && (!runId || x.runId === runId)) ||
                          (allChars() || []).find(x => x.name === name); if(c) novel = c.novel; }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  let url = "";
  try{ url = charImg(novel, name); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return url ? {url: url, own: false} : null;
}
/* 内置头像（data/avatars.js CHARAVATAR）：小说名解析与 charPortrait 同链（卡→INDEX→allChars） */
function charAvatarUrl(runId, name){
  try{
    const m = window.CHARAVATAR || {};
    let card = null;
    try{ if(typeof RP !== "undefined" && RP.findCard) card = RP.findCard(runId, name); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    let novel = (card && card.novel) || "";
    if(!novel){ const r = (INDEX || []).find(x => x.run_id === runId); if(r) novel = r.novel; }
    if(!novel){ const c = (allChars() || []).find(x => x.name === name && (!runId || x.runId === runId)) ||
                          (allChars() || []).find(x => x.name === name); if(c) novel = c.novel; }
    return m[(novel || "") + "|" + (name || "")] || "";
  }catch(e){ return ""; }
}
/* 小头像：卡自带图优先，其次内置方形头像（data/avatars），都没有才回落印章式首字。
   （内置整幅插画不直接裁小图：人在画里只占一角，24px 只剩一团线，所以另备头像图。） */
function chatAvatarHTML(runId, name, cls){
  const ch = esc(String(name || "?")[0]);
  if(!name) return `<span class="mav ${cls || ""}" aria-hidden="true">${ch}</span>`;
  let card = null;
  try{ if(typeof RP !== "undefined" && RP.findCard) card = RP.findCard(runId, name); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  const own = card && (card.img || card.avatar);
  /* PF-3: 有固有尺寸（22×22，CSS 同值）才不抖动；lazy 让不可见消息的头像先不下载 */
  if(own){ const url = String(own); return `<span class="mav ${cls || ""}" aria-hidden="true"><img src="${esc(url)}" alt="" width="22" height="22" loading="lazy" decoding="async" onerror="this.remove()">${ch}</span>`; }
  let novel = (card && card.novel) || "";
  try{
    if(!novel){ const r = (INDEX || []).find(x => x.run_id === runId); if(r) novel = r.novel; }
    if(!novel){ const c = (allChars() || []).find(x => x.name === name && (!runId || x.runId === runId)) ||
                          (allChars() || []).find(x => x.name === name); if(c) novel = c.novel; }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  const m = window.CHARAVATAR || {};
  const av = m[(novel || "") + "|" + name] || "";
  if(av) return `<span class="mav ${cls || ""}" aria-hidden="true"><img src="${esc(av)}" alt="" width="22" height="22" loading="lazy" decoding="async" onerror="this.remove()">${ch}</span>`;
  return `<span class="mav ${cls || ""}" aria-hidden="true">${ch}</span>`;
}
/* 大头像（.avatar 圆角方形）：与 chatAvatarHTML 同优先级，图盖住金底、加载失败摘除回落首字 */
function avatarHTML(runId, name, cls){
  const p = name ? charPortrait(runId, name) : null;
  const ch = esc(String(name || "?")[0]);
  const url = (p && p.own) ? p.url : (name ? charAvatarUrl(runId, name) : "");
  if(url) return `<div class="avatar ${cls || ""}"><img src="${esc(url)}" alt="" width="32" height="32" loading="lazy" decoding="async" onerror="this.remove()">${ch}</div>`;
  return `<div class="avatar ${cls || ""}">${ch}</div>`;
}
/* 情绪变脸 A 档：读当前聊天的情绪档（neutral/joy/tender/sad/angry）。群聊/穿越不分类、不显示。 */
function chatMoodNow(){
  try{
    if(typeof CHAT === "undefined" || !CHAT || CHAT.mode === "traverse" || CHAT.mode === "group") return "neutral";
    if(typeof RP_EMOTION === "undefined" || typeof RP_EMOTION.moodOf !== "function") return "neutral";
    const key = typeof chatHistKey === "function" ? chatHistKey() : "";
    return RP_EMOTION.moodOf(key) || "neutral";
  }catch(e){ return "neutral"; }
}
/* 名牌旁的小情绪标签：单聊可见；无立绘角色也有标签（优雅回落）。 */
function chatMoodTagHTML(){
  try{
    if(typeof CHAT === "undefined" || !CHAT || CHAT.mode === "traverse" || CHAT.mode === "group") return "";
    const mood = chatMoodNow();
    const label = (typeof RP_EMOTION !== "undefined" && typeof RP_EMOTION.moodLabel === "function") ? RP_EMOTION.moodLabel(mood) : mood;
    return `<span class="moodtag" data-mood="${esc(mood)}">${esc(label)}</span>`;
  }catch(e){ return ""; }
}
/* 情绪异步分类完成后的轻量重绘：更新已有标签 + 立绘 data-mood（不重建整页，防闪）。 */
function refreshChatMood(){
  const mood = chatMoodNow();
  const label = (typeof RP_EMOTION !== "undefined" && typeof RP_EMOTION.moodLabel === "function") ? RP_EMOTION.moodLabel(mood) : mood;
  try{
    const tags = (typeof document !== "undefined" && document.querySelectorAll) ? document.querySelectorAll(".moodtag") : [];
    for(const t of tags){ t.dataset.mood = mood; t.textContent = label; }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{ if(typeof paintChatPortrait === "function") paintChatPortrait(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
/* AI 消息名牌：头像 + 名字（单聊/群聊/穿越都显示；穿越的「世界」用卷轴图标） */
function chatWhoHTML(name){
  if(CHAT.mode === "traverse") return `<div class="who whoav"><span class="mav mav-ic" aria-hidden="true">${icon("scroll", 14)}</span><span class="mname">${esc(name)}</span></div>`;
  const rid = CHAT.runId;
  return `<div class="who whoav">${chatAvatarHTML(rid, name)}<span class="seal" aria-hidden="true"></span><span class="mname">${esc(name)}</span>${chatMoodTagHTML()}</div>`;
}
if(typeof window !== "undefined"){
  window.__onEmotionChange = function(key){
    try{ if(typeof chatHistKey === "function" && key && key !== chatHistKey()) return; }catch(e){}
    refreshChatMood();
  };
}

/* ---------- v42-10 等待态：「X正在提笔…」 ----------
 * 流式已开始、还没有 #live 气泡时，在聊天末尾放一行头像 + 「{角色名}正在提笔…」+ 金色墨点。
 * id 固定为 typing：streamToken 首个 token 到达时会移除它；setStreaming(false)（停止/出错/完成的 finally）也会移除。
 * 群聊：已知下一位发言者用其名，否则「对方」；穿越：「世界」。 */
function penWaitName(){
  let sp = null;
  try{ sp = (typeof STREAM_SPEAKER !== "undefined") ? STREAM_SPEAKER : null; }catch(e){ sp = null; }
  if(CHAT.mode === "group") return sp || "对方";
  if(CHAT.mode === "traverse") return sp || "世界";
  return sp || CHAT.name || "对方";
}
function penWaitHTML(name){
  return `<div class="msg penwait" id="typing" role="status" aria-live="polite"><div class="msgcol">`
    + `<div class="who whoav penwait-row">${CHAT.mode === "traverse" ? `<span class="mav mav-ic" aria-hidden="true">${icon("scroll", 14)}</span>` : chatAvatarHTML(CHAT.runId, name)}`
    + `<span class="penwait-t">${esc(name)}正在提笔…</span>`
    + `<span class="penwait-ink" aria-hidden="true"><i></i><i></i><i></i></span></div></div></div>`;
}
function hidePenWait(){ const t = document.getElementById("typing"); if(t) t.remove(); }
function showPenWait(){
  const streaming = (typeof window.__isStreaming === "function") ? window.__isStreaming() : false;
  if(!streaming || document.getElementById("live")) return;
  const log = document.getElementById("chatlog");
  if(!log) return;
  hidePenWait();
  const emp = log.querySelector(".empty"); if(emp) emp.remove();
  let stick = true; /* 插入前判定贴底: 插入后 scrollHeight 变大会误判 (aibox P1) */
  try{ stick = (typeof chatNearBottom === "function") ? !!chatNearBottom() : true; }catch(e){ stick = true; console.warn('[fusheng]', e && e.message || e); }
  log.insertAdjacentHTML("beforeend", penWaitHTML(penWaitName()));
  if(stick){ /* 仅真滚动时标记程序滚动, 避免悬空标记吞掉用户下一次上滑 */
    try{ markProgScroll(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    try{ log.scrollTop = log.scrollHeight; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
}
window.showPenWait = showPenWait;
window.hidePenWait = hidePenWait;

/* ---------- 立绘背景 ---------- */
/* 当前聊天该铺谁的立绘：单聊 = 角色；群聊 = 最近一位发言者（没人说过话取第一位成员）；穿越不铺（世界自带背景） */
function chatPortraitWho(){
  if(CHAT.mode === "traverse") return null;
  if(CHAT.mode === "group"){
    try{
      const h = getHistSafe(chatHistKey());
      for(let i = h.length - 1; i >= 0; i--) if(h[i].role === "assistant" && h[i].speaker) return h[i].speaker;
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    return (CHAT.members || [])[0] || null;
  }
  return CHAT.name || null;
}
/* 最终背景是用户上传图（单聊或自定义全局）就尊重壁纸，不再叠立绘；主题壁纸/卡图则照旧叠。
   判定用 paintChatBg 落的 __BG_FROM_UPLOAD__ 标记：全局图存着但没被选用（跟随主题时）不算。 */
function paintChatPortrait(){
  const el = document.getElementById("chatbgchar");
  if(!el) return;
  let userWall = false;
  try{ const o = getWallOpts(); userWall = !!((o && o.url) || window.__BG_FROM_UPLOAD__); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  const who = userWall ? null : chatPortraitWho();
  const p = who ? charPortrait(CHAT.runId, who) : null;
  const url = p ? p.url : "";
  /* 情绪档挂 data-mood：即使立绘 URL 不变也要更新（异步分类后会再调一次）。无图角色也挂，靠名牌标签体现。 */
  const mood = who ? chatMoodNow() : "neutral";
  if(el.dataset.mood !== mood) el.dataset.mood = mood;
  if(el.dataset.url === url) return;
  el.dataset.url = url;
  const bg = el.parentNode;
  if(!url){ el.classList.remove("on"); if(bg && bg.classList) bg.classList.remove("has-por"); el.style.backgroundImage = ""; return; }
  /* 换图不闪（aibox P1）: 旧图先留着, 新图加载完成才换上——原先先摘 .on 再等 onload,
     说话人一切换立绘先消失再出现, 群聊连闪。 */
  const probe = new Image();
  probe.onload = ()=>{ if(el.dataset.url !== url) return;
    el.style.backgroundImage = `url("${url}")`; el.classList.add("on");
    if(bg && bg.classList) bg.classList.add("has-por"); };
  probe.onerror = ()=>{ if(el.dataset.url === url){ el.style.backgroundImage = ""; el.classList.remove("on"); } };
  probe.src = url;
}

/* ---------- 旁白 / 对白分排 ----------
 * 模型输出的常见写法（本 app 的 prompt 不强制格式，导入卡/预设各有习惯）：
 *   1) 引号对白：「……」“……”『……』"……"，引号外是叙述；
 *   2) *动作* 或 （动作）/(动作) 包起来的舞台说明，其余是台词；
 *   3) 什么记号都没有——整段按 segDefaultType()（默认旁白，可配置为台词）。
 * 规则：引号内 = 对白；*…* / （…）内 = 旁白；记号外的散文——全文出现过引号则是旁白，
 *   仅有星号/全角括号记号则按 segDefaultType()；全文无任何记号、块间 gap、文末 tail 也用 segDefaultType()。
 * 在 md() 产出的 HTML 上做：逐段切成「旁白块 / 对白块」，跨块时把打开的行内标签（<b>/<mark>/<code>）
 * 先闭合再在下一块重开，保证每块都是合法 HTML；相邻同类块合并。 */
const SEG_Q = "\uE010"; /* &quot; 的占位，避免把实体拆开 */
const SEG_OPEN = {"「":"」", "“":"”", "『":"』"};
SEG_OPEN[SEG_Q] = SEG_Q;
function segSplitPara(inner, baseType){
  const toks = inner.replace(/&quot;/g, SEG_Q).split(/(<[^>]+>)/);
  const runs = []; const stack = [];
  let cur = {t: baseType, s: ""}, mode = "base", closer = "", depth = 0;
  const reopen = ()=> stack.map(x => x.open).join("");
  const flush = (nextType)=>{
    const closeTags = stack.slice().reverse().map(x => `</${x.name}>`).join("");
    runs.push({t: cur.t, s: cur.s + closeTags});
    cur = {t: nextType, s: reopen()};
  };
  for(const tk of toks){
    if(!tk) continue;
    if(tk[0] === "<"){
      const m = tk.match(/^<(\/)?([a-zA-Z0-9]+)/);
      if(m){
        if(m[1]){ for(let i = stack.length - 1; i >= 0; i--){ if(stack[i].name === m[2].toLowerCase()){ stack.splice(i, 1); break; } } }
        else if(!/\/>$/.test(tk) && !/^(br|img|hr|wbr)$/i.test(m[2])) stack.push({name: m[2].toLowerCase(), open: tk});
      }
      cur.s += tk; continue;
    }
    for(const ch of tk){
      if(mode === "base"){
        if(SEG_OPEN[ch]){ flush("dlg"); cur.s += ch; mode = "dlg"; closer = SEG_OPEN[ch]; }
        else if(ch === "*"){ flush("nar"); mode = "star"; }
        else if(ch === "（" || ch === "("){ flush("nar"); cur.s += ch; mode = "paren"; depth = 1; }
        else cur.s += ch;
      }else if(mode === "dlg"){
        cur.s += ch;
        if(ch === closer){ flush(baseType); mode = "base"; }
      }else if(mode === "star"){
        if(ch === "*"){ flush(baseType); mode = "base"; } else cur.s += ch;
      }else{ /* paren */
        cur.s += ch;
        if(ch === "（" || ch === "(") depth++;
        else if(ch === "）" || ch === ")"){ if(--depth <= 0){ flush(baseType); mode = "base"; } }
      }
    }
  }
  runs.push(cur);
  /* 引号未闭合兜底（aibox P2）: 段末还停在对白态 = 开引号没等到闭引号。这段若很长,
     多半是旁白里一个落单的开引号而非一句台词, 整段按对白排会全篇变色——超过 60 字
     改判回 baseType; 短的（真被截断的台词）保持对白。 */
  if(mode === "dlg" && runs.length){
    const last = runs[runs.length - 1];
    const vis = last.s.replace(/<[^>]*>/g, "").replace(/&[a-z]+;/g, " ").length;
    if(vis > 60) last.t = baseType;
  }
  return runs.map(r => ({t: r.t, s: r.s.split(SEG_Q).join("&quot;")}))
    .filter(r => r.s.replace(/<[^>]*>/g, "").replace(/[\s\u3000]/g, "").length);
}
/* 无标记内容的默认分排类型。
 * 配置键：localStorage "nd_seg_default_v1"："dlg" → 台词（v41 行为）；其余/未设置/异常 → "nar"（默认）。
 * 作用范围：chatSegHTML 中全文无记号的整段、块间 gap、文末 tail、blocks 为空的兜底。
 * 有引号时 baseType 恒为旁白；无引号（仅星号/括号记号）时 baseType 也跟随本默认值。设置页 UI 另行接线。 */
function segDefaultType(){
  try{
    return localStorage.getItem("nd_seg_default_v1") === "dlg" ? "dlg" : "nar";
  }catch(e){
    return "nar";
  }
}
function chatSegHTML(html){
  html = String(html || "");
  const defT = segDefaultType();
  const hasQuote = /[「“『]|&quot;/.test(html);
  const hasMark = hasQuote || /[*（(]/.test(html.replace(/<[^>]+>/g, ""));
  if(!hasMark) return `<div class="seg seg-${defT}">${html}</div>`;
  const baseType = hasQuote ? "nar" : defT;
  const blocks = [];
  const push = (t, s)=>{ const last = blocks[blocks.length - 1]; if(last && last.t === t) last.s += s; else blocks.push({t: t, s: s}); };
  const re = /<(p|h[1-6]|blockquote|ul|ol|pre)\b[^>]*>[\s\S]*?<\/\1>/g;
  let m, at = 0;
  while((m = re.exec(html))){
    if(m.index > at){ const gap = html.slice(at, m.index); if(gap.trim()) push(defT, gap); }
    at = re.lastIndex;
    if(m[1] === "p"){
      const inner = m[0].replace(/^<p\b[^>]*>/, "").replace(/<\/p>$/, "");
      segSplitPara(inner, baseType).forEach(r => push(r.t, `<p>${r.s}</p>`));
    }else push(m[1] === "blockquote" ? "nar" : "dlg", m[0]);
  }
  if(at < html.length){ const tail = html.slice(at); if(tail.trim()) push(defT, tail); }
  if(!blocks.length) return `<div class="seg seg-${defT}">${html}</div>`;
  return blocks.map(b => `<div class="seg seg-${b.t}">${b.s}</div>`).join("");
}
/* OOC 存档标记：重试失败后原文以「【OOC 存档·原因】正文」存进历史。
 * 标记只是系统贴条，不是正文：摘出来单独做小标签（见 renderChat），
 * 剩下的正文照常走旁白/对白分排 —— 否则无框样式下整条糊成一面墙
 * （2026-11-23 用户真机实报 v85）。reason 里可能带（）如「时代泄漏（手机）」，
 * 但不含 】，故以 】 为界切分。 */
function parseOocTag(content){
  const s = String(content || "");
  const m = /^【OOC 存档·([^】]*)】/.exec(s);
  if(!m) return null;
  return {tag: m[0], reason: m[1], rest: s.slice(m[0].length)};
}
/* 哪些 AI 消息走分排：系统性提示（⚠️ 出错 / （已停止生成））保持原气泡；
 * OOC 存档消息按摘掉标记后的正文判定（只剩标记、正文为空时仍不分排）。 */
function chatSegEligible(m){
  if(!m || m.role !== "assistant") return false;
  let c = String(m.content || "");
  const ooc = parseOocTag(c);
  if(ooc) c = ooc.rest;
  if(!c.trim()) return false;
  return c.indexOf("⚠️") !== 0 && c.indexOf("（已停止") !== 0;
}

/* 场景模板卡（2026-11-23 用户拍板：固定漂亮模板、AI 只负责调用填字）：
 * 接收时结算层已把 AI 填的 场景/标记/大事记 抽成 m.scene 存好，渲染只填模板；
 * 老消息/绕过清理的消息正文里还躺着协议原文的，parseSceneTail 现抽现剥兜底，
 * 保证协议原文永不裸露（截图实报：错括号 + <scene>/<diary> 整段漏出）。 */
const SCENE_PERIOD_LABELS = { dawn: "清晨", morning: "上午", noon: "正午", afternoon: "下午", dusk: "黄昏", night: "夜晚", midnight: "深夜" };
const SCENE_WX_LABELS = { clear: "晴", cloudy: "阴", rain: "雨", snow: "雪", fog: "雾", storm: "暴雨" };
/* 场景卡时间增量显示（aibox P1）: 不再恒按分钟——90 分钟写 1小时30分钟, 整天写天 */
function fmtTimeAdd(m){
  m = Math.round(+m || 0);
  if(m >= 1440 && m % 1440 === 0) return (m / 1440) + "天";
  if(m >= 60) return Math.floor(m / 60) + "小时" + (m % 60 ? (m % 60) + "分钟" : "");
  return m + "分钟";
}
function parseSceneTail(content) {
  let s = String(content || "");
  let card = null;
  const bump = () => { if (!card) card = {}; return card; };
  s = s.replace(/<scene>([\s\S]*?)<\/scene>/gi, (m0, inner) => {
    const c = bump();
    const mp = inner.match(/地点\s*[:：]\s*(.+)/); if (mp && !c.place) c.place = mp[1].trim();
    const mt = inner.match(/时段\s*[:：]\s*([^\s，,；;。]+)/); if (mt && !c.period) c.period = mt[1].trim();
    const mw = inner.match(/天气\s*[:：]\s*([^\s，,；;。]+)/); if (mw && !c.weather) c.weather = mw[1].trim();
    return "";
  });
  s = s.replace(/<diary>([\s\S]*?)<\/diary>/gi, (m0, inner) => {
    const t = inner.trim(); if (t) bump().diary = t;
    return "";
  });
  s = s.replace(/[⟦〚]([^⟧〛]*)[⟧〛]/g, (m0, inner) => {
    const t = inner.trim();
    const tm = t.match(/^\+\s*(\d+)\s*(分钟|小时|天)$/);
    if (tm) { bump().timeAdd = (card.timeAdd || 0) + (+tm[1]) * (tm[2] === "小时" ? 60 : tm[2] === "天" ? 1440 : 1); return ""; }
    const mp = t.match(/^地点\s*=\s*(.+)$/); if (mp) { if (!card || !card.place) bump().place = mp[1].trim(); return ""; }
    const mw = t.match(/^天气\s*=\s*(.+)$/); if (mw) { if (!card || !card.weatherName) bump().weatherName = mw[1].trim(); return ""; }
    const mz = t.match(/^在场\s*=\s*(.+)$/);
    if (mz) { bump().present = mz[1].split(/[,，、]/).map(x => x.trim()).filter(Boolean); return ""; }
    return ""; /* 不认识的标记也是协议，一律剥离 */
  });
  if (!card) return { rest: s, card: null };
  const rest = s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return { rest: rest, card: card };
}
/* 拍立得显影（2026-11-25 借鉴 Tipsy PolaroidStudio）：刚生成/刚挂上的图
 * 在内存里标记为「新鲜」，渲染时带 developing 显影动画；2.6 秒后标记
 * 自动摘除（不触发重渲染，DOM 已定格在终态），历史图只有相纸框。 */
window.__freshImgs = window.__freshImgs || new Set();
function markFreshImg(url){
  if(!url) return;
  try{
    window.__freshImgs.add(url);
    setTimeout(()=>{ try{ window.__freshImgs.delete(url); }catch(e){ console.warn('[fusheng]', e && e.message || e); } }, 2600);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function isFreshImg(url){ try{ return !!url && window.__freshImgs.has(url); }catch(e){ return false; } }

function sceneCardHTML(card, opts) {
  if (!card) return "";
  const place = card.place || "";
  const period = card.period ? (SCENE_PERIOD_LABELS[card.period] || card.period) : "";
  const weather = card.weather ? (SCENE_WX_LABELS[card.weather] || card.weather) : (card.weatherName || "");
  const meta = [period, weather].filter(Boolean).join(" · ");
  const present = (card.present && card.present.length) ? card.present.join("、") : "";
  if (!place && !meta && !present && !card.diary && !card.timeAdd && !card.img) return "";
  let h = `<div class="scenetpl"><div class="sct-head"><span class="sct-k">场景</span>`
    + `<span class="sct-place">${esc(place || "场景变化")}</span>`
    + (card.timeAdd ? `<span class="sct-time">+${fmtTimeAdd(card.timeAdd)}</span>` : "") + `</div>`;
  if (meta || present)
    h += `<div class="sct-meta">${meta ? `<span>${esc(meta)}</span>` : ""}${present ? `<span>在场：${esc(present)}</span>` : ""}</div>`;
  if (card.diary)
    h += `<div class="sct-diary"><span class="sct-dk">大事记</span>${esc(card.diary)}</div>`;
  /* 场景配图（2026-11-24）：有图贴图、无图给配图入口（idx 由 renderChat 传入） */
  const msg = opts && opts.message;
  const binding = card.imageBinding || null;
  const bindingCurrent = !binding || binding.status !== "valid" || !binding.boundRevisionId
    || typeof RP_SCENEIMG === "undefined" || !RP_SCENEIMG.revisionIdOf || !msg
    || String(binding.boundRevisionId) === String(RP_SCENEIMG.revisionIdOf(msg));
  const rawImg = (typeof card.img === "string") ? card.img : "";
  let resolvedImg = rawImg;
  try{ if(rawImg && typeof RP_IMGSTORE !== "undefined" && RP_IMGSTORE && typeof RP_IMGSTORE.resolve === "function") resolvedImg = RP_IMGSTORE.resolve(rawImg); }catch(e){ resolvedImg = rawImg; }
  const safeImg = (bindingCurrent && card.imageStatus !== "invalid" && resolvedImg && /^(data:image\/|https:\/\/)/i.test(resolvedImg)) ? resolvedImg : "";
  /* 场景自动配图（2026-12-15）：生成中显示占位；标记 __autoPending 是内存态非枚举属性，
   * 落盘 JSON 不携带，刷新后不会卡在占位。 */
  const autoPending = !safeImg && !!card.__autoPending;
  if (safeImg)
    h += `<div class="polaroid sm${isFreshImg(safeImg) ? " developing" : ""}"><img class="sct-img" src="${escH(safeImg)}" alt="" onclick="event.stopPropagation();viewImgFull(this.src)"></div>`;
  else if (card.imageStatus === "invalid")
    h += `<div class="sct-img-invalid" role="status">配图已失效 · 回复已修订</div>`;
  else if (card.imageStatus === "evicted")
    h += `<div class="sct-img-invalid" role="status">配图已收起 · 超过聊天图片上限</div>`;
  else if (autoPending)
    h += `<div class="polaroid sm sct-pending" role="status" aria-live="polite"><span class="sct-pending-t">场景配图中…</span></div>`;
  if (opts && opts.idx != null && typeof sceneImgForm === "function" && !autoPending)
    h += `<div class="sct-genrow"><button class="sct-gen" onclick="event.stopPropagation();sceneImgForm(${jq(opts.idx)})">${safeImg ? "重画一张" : "配图"}</button></div>`;
  return h + `</div>`;
}

/* ---------- 2. 角色页：大立绘头图 + 一句台词 + 性格关键词 ---------- */
/* 字段值可能是字符串，也可能是 {v, items:[...]}（蒸馏卡），统一摊平成若干行 */
function cardFieldLines(v){
  if(v == null) return [];
  if(Array.isArray(v)) return v.map(String);
  if(typeof v === "object") return [].concat(v.v ? [String(v.v)] : [], Array.isArray(v.items) ? v.items.map(String) : []);
  return [String(v)];
}
/* 去掉蒸馏证据标注 [S024-2]、列表符、包裹引号 */
function cardLineClean(s){
  return String(s || "").replace(/（\s*\[[^\]]*\]\s*）|\(\s*\[[^\]]*\]\s*\)|\[[A-Za-z]?\d[^\]]*\]/g, "")
    .replace(/^[\s\-–—·•\[\]'"]+|[\s\-–—\[\]'"]+$/g, "").replace(/-{3,}/g, "")
    .replace(/^[「“"『]+|[」”"』]+$/g, "").trim();
}
/* 一句台词：typical_lines 里挑 8–28 字、最接近 16 字的一句（太短不成句，太长一行放不下）；
   没有就退回身份一句话。全部取自卡上已有字段，不编造。 */
function cardQuote(card){
  const f = (card && card.fields) || {};
  const pool = [];
  cardFieldLines(f.typical_lines).forEach(l => String(l).split(/[；;\n]|(?<=^|[\s）)」”"\]])-\s|"\s+"/).forEach(x => {
    const c = cardLineClean(x); if(c) pool.push(c); }));
  let best = "", bd = 1e9;
  pool.forEach(c => { const n = c.length; if(n < 6 || n > 28) return; const d = Math.abs(n - 16); if(d < bd){ bd = d; best = c; } });
  if(best) return {text: best, quote: true};
  const ci = cardLineClean(cardFieldLines(f.core_identity)[0] || card.description || "");
  if(!ci) return null;
  const cut = ci.length > 30 ? (ci.slice(0, 30).match(/.*[，。；、！？]/) || [ci.slice(0, 30)])[0].replace(/[，；、]$/, "") : ci;
  return {text: cut, quote: false};
}
/* 性格关键词：core_traits → temperament_type → personality（导入卡），切成 2–6 字的短词，最多 5 个 */
function cardTraitTags(card){
  const f = (card && card.fields) || {};
  const out = [];
  [f.core_traits, f.temperament_type, f.personality, card && card.personality].forEach(v => {
    cardFieldLines(v).forEach(l => String(l).split(/[；;、,，。/|]/).forEach(x => {
      const c = cardLineClean(x).replace(/[（(][^）)]*[）)]/g, "").replace(/\s+/g, "");
      if(c.length >= 2 && c.length <= 6 && !/\d/.test(c) && out.indexOf(c) < 0 && out.length < 5) out.push(c);
    }));
  });
  return out;
}
function charHeroHTML(runId, nm, card, run){
  const p = charPortrait(runId, nm);
  const novel = (run && run.novel) || (card && card.novel) || "";
  const q = cardQuote(card || {});
  const traits = cardTraitTags(card || {});
  let st = null;
  try{ st = (typeof RP_STATS !== "undefined") ? RP_STATS.get(runId, nm) : null; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  const img = p
    ? `<div class="chx-img${p.own ? " own" : ""}" style="background-image:url(&quot;${esc(p.url)}&quot;)" role="img" aria-label="${esc(nm)}的画像"></div>`
    : `<div class="chx-img chx-noimg" aria-hidden="true"></div>`;
  return `<section class="chx" aria-label="${esc(nm)}">${img}<div class="chx-fade" aria-hidden="true"></div>`
    + `<button class="chx-back" onclick="detailBack()" aria-label="返回">${icon("back", 20)}</button>`
    + `<div class="chx-acts">`
    + `<button class="chx-act${st && st.fav ? " on" : ""}" onclick="toggleFavUI()" aria-pressed="${st && st.fav ? "true" : "false"}">${icon("star", 14)} ${st && st.fav ? "已收藏" : "收藏"}</button>`
    + `<button class="chx-act${st && st.like ? " on" : ""}" onclick="toggleLikeUI()" aria-pressed="${st && st.like ? "true" : "false"}">${icon("thumb-up", 14)} ${st && st.like ? "已点赞" : "点赞"}</button>`
    + `</div>`
    + `<div class="chx-txt"><div class="chx-name">${esc(nm)}</div>`
    + (novel ? `<div class="chx-novel">${esc(novel)}</div>` : "")
    + (q ? `<div class="chx-quote${q.quote ? "" : " plain"}">${q.quote ? "「" + esc(q.text) + "」" : esc(q.text)}</div>` : "")
    + (traits.length ? `<div class="chx-tags">` + traits.map(t => `<span class="chx-tag">${esc(t)}</span>`).join("") + `</div>` : "")
    + `</div></section>`;
}

/* ---------- 3. 书架：继续上次 / 最近聊过 / 书封结识进度 ---------- */
/* 游玩统计原样读（RP_STATS 不暴露全量列表；只读不写） */
function shelfStatsAll(){
  try{ const d = JSON.parse(localStorage.getItem("nd_playstats_v1")); return (d && typeof d === "object" && !Array.isArray(d)) ? d : {}; }catch(e){ return {}; }
}
function shelfNovelOf(runId){
  if(runId === "custom") return "自创角色";
  if(runId === "imported") return "导入角色卡";
  const r = (INDEX || []).find(x => x.run_id === runId);
  return r ? r.novel : "";
}
/* 会话置顶（2026-11-25 借鉴 Tipsy 聊天列表 pin）：nd_chat_pins_v1 存
 * "runId|name" 数组，置顶的在「最近聊过」里排最前并带针标，上限 20。 */
function chatPins(){ try{ const p = JSON.parse(localStorage.getItem("nd_chat_pins_v1") || "[]"); return Array.isArray(p) ? p : []; }catch(e){ return []; } }
function isChatPinned(runId, name){ return chatPins().indexOf(runId + "|" + name) >= 0; }
window.toggleChatPin = (runId, name)=>{
  const k = runId + "|" + name;
  let p = chatPins();
  p = (p.indexOf(k) >= 0) ? p.filter(x => x !== k) : [k].concat(p);
  try{ localStorage.setItem("nd_chat_pins_v1", JSON.stringify(p.slice(0, 20))); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* 置顶后整页重绘会把「最近聊过」横排滚回最左（aibox P2）: 先存 scrollLeft 再恢复 */
  const rr = document.querySelector(".recentrow");
  const sl = rr ? rr.scrollLeft : 0;
  showRuns();
  const rr2 = document.querySelector(".recentrow");
  if(rr2 && sl) rr2.scrollLeft = sl;
};
/* 最近聊过：置顶优先，其次按最后活跃时间倒序（开过局的才算） */
function shelfRecent(n){
  const d = shelfStatsAll();
  return Object.keys(d).map(k => { const i = k.indexOf("|"); return {runId: k.slice(0, i), name: k.slice(i + 1), st: d[k] || {}}; })
    .filter(x => x.runId && x.name && (x.st.s > 0 || x.st.t > 0))
    .sort((a, b) => ((isChatPinned(b.runId, b.name) ? 1 : 0) - (isChatPinned(a.runId, a.name) ? 1 : 0)) || ((b.st.last || 0) - (a.st.last || 0))).slice(0, n || 10);
}
/* 相对时间：书架「继续上次」卡用（刚刚 / 3 小时前 / 昨天 / 12 月 3 日）。
   now 可注入便于单测固定时钟；未来时间（用户改系统时间）按「刚刚」处理，不出现负数。 */
function shelfRelTime(ts, now){
  ts = Number(ts) || 0;
  if(!ts) return "";
  now = Number(now) || Date.now();
  const mins = Math.floor(Math.max(0, now - ts) / 60000);
  if(mins < 1) return "刚刚";
  if(mins < 60) return mins + " 分钟前";
  const hrs = Math.floor(mins / 60);
  if(hrs < 24) return hrs + " 小时前";
  const days = Math.floor(hrs / 24);
  if(days === 1) return "昨天";
  if(days < 7) return days + " 天前";
  const d = new Date(ts), n = new Date(now);
  const md = (d.getMonth() + 1) + " 月 " + d.getDate() + " 日";
  return d.getFullYear() === n.getFullYear() ? md : d.getFullYear() + " 年 " + md;
}
/* 上次聊天：nd_chat_last（startChat/switchChat 写入）+ 该会话确有记录。
   ts 取最后一条消息的 ts（真实最后活动），缺失才回落到游玩统计的 last。 */
function shelfLastChat(){
  let v = null;
  try{ v = localStorage.getItem("nd_chat_last"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!v || v.indexOf("|") < 0) return null;
  const i = v.indexOf("|"), runId = v.slice(0, i), name = v.slice(i + 1);
  let h = [];
  try{ h = getHistSafe(chatKey(runId, name)); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  const st = shelfStatsAll()[v] || {};
  if(!h.length && !(st.s > 0)) return null;
  let snip = "";
  const stripSnip = (m, idx)=>{ /* 协议剥离 (aibox P1); 不可用/异常时回落原文 */
    let s = String(m.content);
    if(typeof stripAssistantBody !== "function") return s;
    try{
      const r = stripAssistantBody(m, idx, idx === h.length - 1);
      if(r && typeof r.body === "string") s = r.body;
    }catch(e){ console.warn('[fusheng]', e && e.message || e); return String(m.content); }
    return s
      .replace(/<(scene|diary)\b[^>]*>[\s\S]*$/i, "")   /* 未闭合协议块(截断)整体去掉 */
      .replace(/<\/?[a-z][\w-]*\b[^>]*>/gi, "")        /* 残留标签 */
      .split(/\n/).filter(l => !/^\s*(地点|天气|时间|人物|在场|场景)\s*[：:]\s*$/.test(l)).join("\n"); /* 孤立场景字段名(白名单, 防误删正文短行) */
  };
  for(let j = h.length - 1; j >= 0; j--){
    if(h[j] && h[j].role === "assistant" && h[j].content){
      const s2 = stripSnip(h[j], j).trim();
      if(s2){ snip = s2; break; } /* 纯卡片/纯场景消息剥空后继续往前找 */
    }
  }
  if(!snip && h.length){ const _last = h[h.length - 1] || {}; snip = _last.role === "assistant" ? stripSnip(_last, h.length - 1) : String(_last.content || ""); } /* 兜底也剥协议: AI 句不裸奔, 只有用户句才用原句 */
  snip = snip.replace(/[*#>`]/g, "").replace(/\s+/g, " ").trim();
  const tail = h.length ? h[h.length - 1] : null;
  const ts = Math.max(Number(st.last) || 0, (tail && Number(tail.ts)) || 0);
  return {runId: runId, name: name, novel: shelfNovelOf(runId), snip: snip.length > 40 ? snip.slice(0, 40) + "…" : snip, turns: st.t || 0, ts: ts};
}
window.resumeLastChat = ()=>{ const l = shelfLastChat(); if(l) startChat(l.runId, l.name); };
/* 每本书「已结识 X/Y 人」：开过局的角色数 / 书中角色数 */
function shelfBookProgress(r){
  const total = (r.characters || []).length;
  if(!total) return null;
  const d = shelfStatsAll();
  const met = r.characters.filter(n => { const s = d[r.run_id + "|" + n]; return s && (s.s > 0 || s.t > 0); }).length;
  return met ? {met: met, total: total, pct: Math.round(met * 100 / total)} : null;
}
/* ---------- 主题包十件套（2026-12-19 一期）：首页场景头图 + 常驻小助手卡 ----------
 * 仅包主题渲染；助手卡遵循既有解耦规则：未自设经典人设且「跟随主题」开时才出
 * （ND_CLASSICS.themeAsst），自设人设/关闭跟随 = 不渲染，绝不越权覆盖。
 * 折叠态记 localStorage，不影响书架主流程；资产未入包时 onerror 隐藏不破页。 */
const PACK_ASST_FOLD_KEY = "nd_pack_asst_fold_v1";
function packHeroHTML(){
  try{
    if(typeof RP_THEME === "undefined") return "";
    const pk = RP_THEME.THEME_PACKS && RP_THEME.THEME_PACKS[RP_THEME.get()];
    if(!pk || !pk.hero) return "";
    return `<div class="pack-hero" aria-hidden="true"><img src="${esc(pk.hero)}" alt="" loading="lazy" decoding="async" onerror="this.parentNode.classList.add('pack-hero-off')"></div>`;
  }catch(e){ return ""; }
}
function packAsstCardHTML(){
  try{
    if(typeof RP_THEME === "undefined" || typeof ND_CLASSICS === "undefined") return "";
    const tid = RP_THEME.get();
    const pk = RP_THEME.THEME_PACKS && RP_THEME.THEME_PACKS[tid];
    if(!pk || !pk.avatar) return "";
    const asst = ND_CLASSICS.themeAsst ? ND_CLASSICS.themeAsst() : null;
    if(!asst || asst.theme !== tid) return "";
    const short = (ND_CLASSICS.THEME_ASST[tid] && ND_CLASSICS.THEME_ASST[tid].card) || asst.greeting;
    let folded = false;
    try{ folded = localStorage.getItem(PACK_ASST_FOLD_KEY) === "1"; }catch(e){}
    return `<div class="pack-asst${folded ? " fold" : ""}" onclick="openAssistant()" role="button" tabindex="0" aria-label="和小助手${esc(asst.name)}对话">`
      + `<span class="pack-asst-av"><img src="${esc(pk.avatar)}" alt="" width="60" height="60" loading="lazy" decoding="async" onerror="this.style.display='none'"></span>`
      + `<span class="pack-asst-tx"><span class="pack-asst-nm">AI · ${esc(asst.name)}</span>`
      + `<span class="pack-asst-gt">${esc(short)}</span></span>`
      + `<span class="pack-asst-wav" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>`
      + `<button type="button" class="pack-asst-fold" aria-label="${folded ? "展开" : "收起"}小助手卡" onclick="event.stopPropagation();packAsstFold()" aria-hidden="true" tabindex="-1">${folded ? "▾" : "▴"}</button>`
      + `</div>`;
  }catch(e){ return ""; }
}
window.packAsstFold = function(){
  let folded = false;
  try{
    folded = localStorage.getItem(PACK_ASST_FOLD_KEY) === "1";
    localStorage.setItem(PACK_ASST_FOLD_KEY, folded ? "0" : "1");
  }catch(e){}
  const el = document.querySelector(".pack-asst");
  if(el){
    el.classList.toggle("fold", !folded);
    const fb = el.querySelector(".pack-asst-fold");
    if(fb){ fb.textContent = folded ? "▴" : "▾"; fb.setAttribute("aria-label", (folded ? "收起" : "展开") + "小助手卡"); }
  }
};
function shelfTopHTML(){
  const last = shelfLastChat();
  const recent = shelfRecent(10);
  let h = packHeroHTML();
  if(last){
    const when = shelfRelTime(last.ts);
    h += `<button class="resume" onclick="resumeLastChat()" aria-label="继续上次：和${esc(last.name)}的聊天">`
      + chatAvatarHTML(last.runId, last.name, "lg")
      + `<span class="resume-txt"><span class="resume-k"><span>继续上次</span>`
      + (when ? `<span class="resume-t">${esc(when)}</span>` : "")
      + `</span>`
      + `<span class="resume-n">${esc(last.name)}<span class="resume-b">${esc(last.novel ? "《" + last.novel + "》" : "")}</span></span>`
      + (last.snip ? `<span class="resume-s">${esc(last.snip)}</span>` : "")
      + `</span><span class="resume-go" aria-hidden="true">${icon("chat", 16)} 续聊</span></button>`;
  }
  if(recent.length){
    h += `<h2 class="sec shelf-sec">最近聊过</h2><div class="recentrow" data-xfade>`
      + recent.map(x => { const pn = isChatPinned(x.runId, x.name);
        return `<span class="recent-wrap${pn ? " pinned" : ""}"><button class="recent" onclick="startChat('${jq(x.runId)}','${jq(x.name)}')">`
        + chatAvatarHTML(x.runId, x.name, "lg")
        + `<span class="recent-n">${esc(x.name)}</span><span class="recent-b">${esc(shelfNovelOf(x.runId))}</span></button>`
        + `<button class="recent-pin${pn ? " on" : ""}" onclick="toggleChatPin('${jq(x.runId)}','${jq(x.name)}')" title="${pn ? "取消置顶" : "置顶会话"}" aria-label="${pn ? "取消置顶" : "置顶会话"}">${icon("pin", 12)}</button></span>`; }).join("")
      + `</div>`;
  }
  if(!last && !recent.length){
    /* 空态瘦身：没聊过时只留一行小字提示，不放大图占首屏（书才是主角） */
    h += `<div class="shelf-empty shelf-empty-slim"><div class="shelf-empty-s">还没有聊过的人——挑一本书翻开，聊过之后这里会留着「继续上次」。</div></div>`;
  }
  /* 常驻小助手卡：放「继续上次」之后、分区标题之前（还原样板稿下半屏核心卡） */
  h += packAsstCardHTML();
  return h + `<h2 class="sec shelf-sec">书架</h2>`;
}

/* ---------- 4. 底栏四栏：创作中心 / 我的 ---------- */
/* 创作：原「蒸馏 / 穿越 / 写卡」三个顶层页收进这里，路由名与函数都不变（setNav('distill') 等照常可用） */
function showCreateHub(){
  __backAction = null;
  document.body.classList.remove("chatmode", "immersive");
  titleEl.textContent = "创作"; subEl.textContent = "蒸馏一本书 · 穿进书里 · 写一张卡";
  const tiles = [
    {nav: "distill", ic: "sparkles", seal: "蒸", name: "蒸馏", desc: "把一部小说蒸馏成可对话的角色、剧情线与世界书"},
    {nav: "traverse", ic: "masks", seal: "穿", name: "穿越", desc: "魂穿、走原著线、肉身穿越、组团——进入书里活"},
    {nav: "writer", ic: "edit", seal: "写", name: "写卡", desc: "从零写一张角色卡，或导入 / 编辑已有的卡"},
  ];
  view.innerHTML = `<div class="hubgrid">` + tiles.map(t =>
    `<button class="hubtile" onclick="setNav('${jq(t.nav)}')"><span class="hub-seal" aria-hidden="true">${t.seal}</span>`
    + `<span class="hub-ic" aria-hidden="true">${icon(t.ic, 24)}</span>`
    + `<span class="hub-n">${t.name}</span><span class="hub-d">${t.desc}</span><span class="hub-go" aria-hidden="true">›</span></button>`).join("")
    + `</div>`
    + `<button class="hubassist" onclick="openAssistant()"><span class="hub-ic" aria-hidden="true">${icon("asst-logo", 28)}</span>`
    + `<span><span class="hub-n">${(typeof asstCurName === "function") ? esc(asstCurName()) : "浮生小助手"}</span><span class="hub-d">不知道从哪下手？问它功能怎么用，或让它帮你建角色、写世界书</span></span></button>`;
}
/* 我的：原「设置」整页 + 顶部一块本机游玩统计（数据只读 nd_playstats_v1，纯本地） */
function meStatsHTML(){
  const d = shelfStatsAll();
  let s = 0, t = 0, tok = 0, met = 0, fav = [];
  Object.keys(d).forEach(k => { const x = d[k] || {};
    s += x.s || 0; t += x.t || 0; tok += (x.pi || 0) + (x.po || 0);
    if(x.s > 0 || x.t > 0) met++;
    if(x.fav){ const i = k.indexOf("|"); fav.push({runId: k.slice(0, i), name: k.slice(i + 1)}); } });
  const F = (typeof RP_STATS !== "undefined" && RP_STATS.fmt) ? RP_STATS.fmt : (n => String(n));
  return `<div class="mehead"><div class="me-t" data-brand="1">我的浮生</div>`
    + `<div class="megrid">`
    + `<div class="mecell"><b>${met}</b><span>结识角色</span></div>`
    + `<div class="mecell"><b>${s}</b><span>开局次数</span></div>`
    + `<div class="mecell"><b>${t}</b><span>对话轮数</span></div>`
    + `<div class="mecell"><b>${F(tok)}</b><span>估算用量</span></div>`
    + `</div>`
    + (fav.length ? `<div class="me-fav"><span class="kv">收藏</span><div class="recentrow" data-xfade>` + fav.map(x =>
        `<button class="recent" onclick="charDetail('${jq(x.runId)}','${jq(x.name)}')">${chatAvatarHTML(x.runId, x.name, "lg")}<span class="recent-n">${esc(x.name)}</span></button>`).join("") + `</div></div>` : "")
    + `<div class="kv me-note">统计只存本机，用量为估算值</div>`
    + `</div>`;
}
function showMe(opt){
  showSettings(opt);
  titleEl.textContent = "我的"; subEl.textContent = "游玩数据 · 设置";
  try{ view.insertAdjacentHTML("afterbegin", meStatsHTML()); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
