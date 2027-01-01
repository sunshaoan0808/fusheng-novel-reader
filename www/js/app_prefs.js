/* 浮生 · app 分段 11：成就、字号缩放、PIN 应用锁、聊天记录搜索、打字机效果
 * v41 从 app.js 原样迁出（原 app.js 第 3079–3589 行，代码未改动）。经典脚本：顶层 function 仍是全局，
 * 顶层 const/let 进共享的全局词法作用域（其它脚本可按裸名访问，但不挂 window）。
 * 加载顺序见 index.html：js/app_*.js 按编号紧挨在 app.js 之前，顺序即原 app.js 内的先后。 */
/* ============ P1-6: 轻量本地成就 ============ */
window.achvUnlock = (id)=>{
if(typeof RP_ACHV==="undefined") return;
if(RP_ACHV.unlock(id)) achvToast(id);
};
let ACHV_TOAST_TIMER = null;
let RP_TOAST_TIMER = null;
/* v41 新手提示排队：首次提示（沉浸引导 / 消息操作 / 🧠 命中…）一次只出一条，
   上一条显示完（dur）再隔 400ms 出下一条，避免几条提示叠在一起。fn 返回 false 表示本条作废、立即放行下一条。 */
window.rpTip = (function(){
  const Q = []; let busy = false;
  function next(){
    const it = Q.shift();
    if(!it){ busy = false; return; }
    busy = true;
    let shown = true;
    try{ shown = it.fn() !== false; }catch(e){ shown = false; }
    setTimeout(next, shown ? it.dur + 400 : 0);
  }
  return function(fn, dur){ Q.push({fn:fn, dur:dur||2800}); if(!busy) next(); };
})();
/* 通用轻提示: 失败/解析失败时 toast 提示, 不中断流程 */
window.rpToast = (msg, action)=>{
let el = document.getElementById("rpToast");
if(!el){ el = document.createElement("div"); el.id = "rpToast"; el.className = "achv-toast"; el.setAttribute("role", "status"); el.setAttribute("aria-live", "polite"); document.body.appendChild(el); }
el.textContent = msg;
el.style.pointerEvents = action ? "auto" : "none";
if(action && typeof action.onClick === "function"){ const b=document.createElement("button"); b.type="button"; b.textContent=action.label || "去设置"; b.onclick=action.onClick; el.appendChild(b); }
openAnimated(el, "show");
if(RP_TOAST_TIMER) clearTimeout(RP_TOAST_TIMER);
RP_TOAST_TIMER = setTimeout(()=>closeAnimated(el, "show"), 2600);
};
function achvToast(id){
const def = RP_ACHV.DEFS.find(d=>d.id===id); if(!def) return;
let el = document.getElementById("achvToast");
if(!el){ el = document.createElement("div"); el.id = "achvToast"; el.className = "achv-toast achv-toast--achv"; el.setAttribute("role", "status"); el.setAttribute("aria-live", "polite"); document.body.appendChild(el); }
el.innerHTML = `${icon("check",14)} 成就解锁: <b>${esc(def.name)}</b><br><span class="dim">${esc(def.desc)}</span>`;
openAnimated(el, "show");
if(ACHV_TOAST_TIMER) clearTimeout(ACHV_TOAST_TIMER);
ACHV_TOAST_TIMER = setTimeout(()=>closeAnimated(el, "show"), 2600);
}
/* P2 命名主题切换 */
function refreshAsstFollowPreview(){
  const followBox = document.getElementById("asstfollowbox");
  if(followBox){ followBox.replaceChildren(); followBox.insertAdjacentHTML("beforeend", asstFollowHTML()); }
}
function themeWriteNotice(action, result){
const reason = {read:"读取主题设置失败", write:"存储拒绝写入", missing:"主题不存在", limit:"自定义主题已达 24 套上限，请先删除一套", partial:"部分更改已保存，请检查当前主题"};
rpToast(action + "：" + (reason[result.reason] || "无法完成，请重试"));
}
window.setThemeUI = (id)=>{
if(typeof RP_THEME === "undefined") return;
const result = RP_THEME.selectTheme(id);
if(!result.ok){ themeWriteNotice("切换主题失败", result); if(!result.changed) return; }
__chatPerfInvalidate();
/* 刷新口径统一（aibox P1）: 与文字阴影等局部刷新一致, 只重绘本卡区保住设置页滚动位置,
   不再整页 showSettings 重建; 容器不在（从别处调用）才回落整页。 */
const box = document.getElementById("themecardsbox");
if(box) box.innerHTML = themeCardsHTML(); else showSettings();
refreshAsstFollowPreview();
try{ if(typeof refreshAsstIdentity === "function") refreshAsstIdentity(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
};
function themeCardsHTML(){
try{
if(typeof RP_THEME === "undefined") return "";
const cur = RP_THEME.get();
/* 主题包十件套⑧（2026-12-19 一期）：完整主题包单列 2 列宽卡置顶，用 card-preview 横版
 * 预览图（场景+助手角像合成，图面零文字标签），图下仅一行粗体主题名 + 一行精简副标，
 * 彻底终结旧 5 胶囊撞车；中式色板保持 3 列分区。资产未入包时 onerror 隐藏退回渐变底。 */
const PACK_SUB = {nixiao:"赛博夜城", xiuchen:"废土荒原", tieqiong:"重装机甲", suzhou:"现代极简"};
const packOfT = t=>(RP_THEME.THEME_PACKS && RP_THEME.THEME_PACKS[t.id]) || null;
const packCard = t=>{
  const pk = packOfT(t);
  const asst = (typeof ND_CLASSICS !== "undefined" && ND_CLASSICS.THEME_ASST) ? ND_CLASSICS.THEME_ASST[t.id] : null;
  const sub = (PACK_SUB[t.id] || t.name) + " · 助手 " + (asst ? asst.name : "随主题");
  const g = t.wp && t.wp.kind === "gradient" ? RP_THEME.WP_GRADIENTS[t.wp.id] : null;
  return `<div class="themecard packcard${cur===t.id?" on":""}" onclick="setThemeUI('${jq(t.id)}')" role="button" tabindex="0">`
    + `<span class="packprev2" style="${pk && pk.cardPreview ? "" : "background:" + (g ? esc(g.css) : "var(--bg2)")}">`
    + (pk && pk.cardPreview ? `<img src="${esc(pk.cardPreview)}" alt="" width="400" height="240" loading="lazy" decoding="async" onerror="this.remove()">` : "")
    + `<span class="pkbadge">完整主题包</span></span>`
    + `<span class="tname">${esc(t.name)}</span><span class="tdesc">${esc(sub)}</span></div>`;
};
const card = t=>`
<div class="themecard${cur===t.id?" on":""}" onclick="setThemeUI('${jq(t.id)}')">
<div class="dots"><span class="dot" style="background:${t.vars["--bg"]}"></span><span class="dot" style="background:${t.vars["--gold"]}"></span><span class="dot" style="background:${t.vars["--ink"]}"></span></div>
<div class="tname">${esc(t.name)}</div><div class="tdesc">${esc(t.desc)}</div></div>`;
const dark = RP_THEME.THEMES.filter(t=>!t.light && !packOfT(t)), light = RP_THEME.THEMES.filter(t=>t.light && !packOfT(t));
const packs = RP_THEME.THEMES.filter(t=>!!packOfT(t));
let h = packs.length ? `<div class="themesub">完整主题包</div><div class="themerow packrow">` + packs.map(packCard).join("") + `</div>` : "";
h += `<div class="themesub">中式色板 · 夜间</div><div class="themerow">` + dark.map(card).join("") + `</div>`
+ `<div class="themesub">中式色板 · 日间</div><div class="themerow">` + light.map(card).join("") + `</div>`;
/* 我的主题：用户命名的自定义主题（色板基底 + 壁纸 + 字体快照） */
const customs = RP_THEME.listCustom ? RP_THEME.listCustom() : [];
if(customs.length){
  const ccard = c=>{
    const b = RP_THEME.def(c.base);
    return `<div class="themecard${cur===c.id?" on":""}" onclick="setThemeUI('${jq(c.id)}')">
<div class="dots"><span class="dot" style="background:${b.vars["--bg"]}"></span><span class="dot" style="background:${b.vars["--gold"]}"></span><span class="dot" style="background:${b.vars["--ink"]}"></span></div>
<div class="tname">${esc(c.name)}<span style="float:right;color:var(--ink-faint);padding:8px 10px;margin:-6px -4px" onclick="event.stopPropagation();delCustomThemeUI('${jq(c.id)}')">✕</span></div>
<div class="tdesc">自定义 · ${esc(b.name)}色板 · 壁纸：${esc(RP_THEME.wallpaperLabel(c.wp))}</div></div>`;
  };
  h += `<div class="themesub">我的主题</div><div class="themerow">` + customs.map(ccard).join("") + `</div>`;
}
h += `<div class="btnrow" style="margin-top:10px"><button class="btn ghost" onclick="saveCustomThemeUI()">＋ 把当前外观存为主题</button></div>
<div class="kv" style="margin-top:6px">把现在的色板、壁纸（跟随主题或你的自定义图）和字体一起命名保存，以后一键切回。</div>`;
return h;
}catch(e){ return ""; }
}
/* ============ 主题小助手开关（M4，2026-12-18）============
 * 「小助手跟随主题」：开=未自设经典人设时随主题包换名字/口吻/头像；关=固定原版浮生小助手。
 * 用户自设经典收录人设（nd_classics_persona 有值）时永远优先，本开关不覆盖不清除。 */
function asstFollowHTML(){
  try{
    if(typeof ND_CLASSICS === "undefined" || !ND_CLASSICS.followTheme) return "";
    const follow = ND_CLASSICS.followTheme();
    const p = ND_CLASSICS.persona ? ND_CLASSICS.persona() : null;
    const hasCustom = !!(p && p.text);
    const cur = RP_THEME.get();
    const pk = RP_THEME.THEME_PACKS && RP_THEME.THEME_PACKS[cur];
    const ta = (!hasCustom && follow && pk && ND_CLASSICS.themeAsst) ? ND_CLASSICS.themeAsst() : null;
    const av = ta ? `<img class="asstav" src="assets/themes/${esc(ta.theme)}/avatar.webp" alt="" width="40" height="40" loading="lazy" decoding="async" onerror="this.style.display='none'">` : "";
    let status;
    if(hasCustom) status = `已自设小助手人设「${esc(p.name || "")}」——切换主题不会覆盖；清除该人设后本开关才生效。`;
    else if(ta) status = `当前跟随主题：<b>${esc(ta.name)}</b>（${esc((RP_THEME.def(cur) || {}).name || cur)}主题助手）`;
    else status = follow ? "当前：跟随主题（当前主题无预置主题助手，使用原版浮生小助手）" : "当前：固定原版浮生小助手";
    return `<div class="asstfollow">${av}<div class="asstfollow-t">${status}</div></div>`
      + `<label class="asstfollow-sw"><input type="checkbox" ${follow ? "checked" : ""} onchange="setAsstFollowThemeUI(this.checked)"> 小助手跟随主题（换主题时自动换形象与口吻）</label>`;
  }catch(e){ return ""; }
}
window.setAsstFollowThemeUI = (v)=>{
  try{ if(typeof ND_CLASSICS !== "undefined" && ND_CLASSICS.setFollowTheme) ND_CLASSICS.setFollowTheme(!!v); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  refreshAsstFollowPreview();
  const tb = document.getElementById("themecardsbox");
  if(tb) tb.innerHTML = themeCardsHTML();
  try{ if(typeof refreshAsstIdentity === "function") refreshAsstIdentity(); }catch(e){}
};

/* 保存当前外观为自定义主题：快照 = 基底色板 + 当前生效壁纸 + 当前字体组 */
window.saveCustomThemeUI = async ()=>{
try{
if(typeof RP_THEME === "undefined" || typeof uiPrompt === "undefined") return;
const name = await uiPrompt("存为自定义主题", "给这套外观起个名字：", "");
if(name === null) return;
const nm = String(name || "").trim();
if(!nm){ rpToast("名字不能为空"); return; }
const result = RP_THEME.saveCustomResult(nm);
if(!result.ok){ themeWriteNotice("保存主题失败", result); return; }
showSettings();
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
};
/* ---------- 动效（预设组 × 速度档，RP_MOTION） ---------- */
function motionCardsHTML(){
try{
if(typeof RP_MOTION === "undefined") return "";
const cur = RP_MOTION.get();
const pcard = p=>`<div class="themecard${cur.preset===p.id?" on":""}" onclick="setMotionUI('${jq(p.id)}')">
<div class="tname">${esc(p.name)}</div><div class="tdesc">${esc(p.desc)}</div></div>`;
const sbtn = s=>`<button class="btn ${cur.speed===s.id?"":"ghost"}" onclick="setMotionSpeedUI('${jq(s.id)}')">${esc(s.name)}</button>`;
return `<div class="themesub">风格</div><div class="themerow">` + RP_MOTION.PRESETS.map(pcard).join("") + `</div>`
+ `<div class="themesub">速度</div><div class="btnrow">` + RP_MOTION.SPEEDS.map(sbtn).join("") + `</div>`
+ `<div class="kv" style="margin-top:6px">速度对全部动效统一生效（页面切换、消息浮现、抽屉滑出、背景呼吸）。</div>`;
}catch(e){ return ""; }
}
function refreshMotionBox(){
const b = document.getElementById("motionbox");
if(b) b.innerHTML = motionCardsHTML();
}
window.setMotionUI = (id)=>{
try{
  if(typeof RP_MOTION !== "undefined" && !RP_MOTION.setPreset(id)) rpToast("动效设置保存失败，请重试");
}catch(e){ console.warn('[fusheng]', e && e.message || e); rpToast("动效设置保存失败，请重试"); }
refreshMotionBox();
};
window.setMotionSpeedUI = (id)=>{
try{
  if(typeof RP_MOTION !== "undefined" && !RP_MOTION.setSpeed(id)) rpToast("动效速度保存失败，请重试");
}catch(e){ console.warn('[fusheng]', e && e.message || e); rpToast("动效速度保存失败，请重试"); }
refreshMotionBox();
};
window.delCustomThemeUI = async (id)=>{
try{
if(typeof RP_THEME === "undefined") return;
if(typeof uiConfirm !== "undefined" && !(await uiConfirm("删除这个自定义主题？", ""))) return;
const result = RP_THEME.removeCustomResult(id);
if(!result.ok){ themeWriteNotice("删除主题失败", result); if(!result.changed) return; }
showSettings();
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
};
/* ---------- 文字阴影（关/柔/浓，RP_TSHADOW） ---------- */
function tshadowCardsHTML(){
try{
if(typeof RP_TSHADOW === "undefined") return "";
const cur = RP_TSHADOW.get();
return `<div class="themerow" style="margin-top:8px">` + RP_TSHADOW.LEVELS.map(l=>`
<div class="themecard${cur===l.id?" on":""}" onclick="setTShadowUI('${jq(l.id)}')">
<div class="tname">${esc(l.name)}</div><div class="tdesc">${esc(l.desc)}</div></div>`).join("") + `</div>`;
}catch(e){ return ""; }
}
function refreshTShadowBox(){
const b = document.getElementById("tshadowbox");
if(b) b.innerHTML = tshadowCardsHTML();
}
window.setTShadowUI = (id)=>{
try{
  if(typeof RP_TSHADOW !== "undefined" && RP_TSHADOW.apply(id, true) == null){ rpToast("文字阴影保存失败，请重试"); return; }
}catch(e){ console.warn('[fusheng]', e && e.message || e); rpToast("文字阴影保存失败，请重试"); return; }
__chatPerfInvalidate();
refreshTShadowBox();
};
/* ---------- 对话样式（无框/毛玻璃/气泡，RP_MSGSTYLE） ---------- */
function chatstyleCardsHTML(){
try{
if(typeof RP_MSGSTYLE === "undefined") return "";
const cur = RP_MSGSTYLE.get();
return `<div class="themerow" style="margin-top:8px">` + RP_MSGSTYLE.LEVELS.map(l=>`
<div class="themecard${cur===l.id?" on":""}" onclick="setChatStyleUI('${jq(l.id)}')">
<div class="tname">${esc(l.name)}</div><div class="tdesc">${esc(l.desc)}</div></div>`).join("") + `</div>`;
}catch(e){ return ""; }
}
function refreshChatStyleBox(){
const b = document.getElementById("chatstylebox");
if(b) b.innerHTML = chatstyleCardsHTML();
}
window.setChatStyleUI = (id)=>{
try{
  if(typeof RP_MSGSTYLE !== "undefined" && RP_MSGSTYLE.apply(id, true) == null){ rpToast("对话样式保存失败，请重试"); return; }
}catch(e){ console.warn('[fusheng]', e && e.message || e); rpToast("对话样式保存失败，请重试"); return; }
__chatPerfInvalidate();
refreshChatStyleBox();
};
/* ---------- 无标记分排默认（I3: nd_seg_default_v1, segDefaultType 在 js/app_ui.js） ---------- */
function segDefaultCardsHTML(){
try{
if(typeof segDefaultType !== "function") return "";
const cur = segDefaultType();
const opts = [{id:"nar", name:"旁白", desc:"没加引号的散文按叙述排（推荐，叙事向）"},{id:"dlg", name:"台词", desc:"没加引号的散文按角色台词排（旧版行为）"}];
return `<div class="themerow" style="margin-top:8px">` + opts.map(o=>`
<div class="themecard${cur===o.id?" on":""}" onclick="setSegDefaultUI('${jq(o.id)}')">
<div class="tname">${o.name}</div><div class="tdesc">${o.desc}</div></div>`).join("") + `</div>`;
}catch(e){ return ""; }
}
function refreshSegDefaultBox(){
const b = document.getElementById("segdefaultbox");
if(b) b.innerHTML = segDefaultCardsHTML();
}
window.setSegDefaultUI = (id)=>{
try{ localStorage.setItem("nd_seg_default_v1", id === "dlg" ? "dlg" : "nar"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
__chatPerfInvalidate();
refreshSegDefaultBox();
};
/* 字体组切换（内置开源字体，rp/theme.js RP_FONT；非当前字体预览在进入视口附近再触发 @font-face 加载，避免首屏解码 10MB+ WOFF2） */
function observeFontPreviews(root){
try{
const host = root || document.getElementById("fontcardsbox");
if(!host || !host.querySelectorAll) return;
/* 字体区重绘会换掉所有节点：先断开上一轮观察器，避免旧 observer 一直持有 detach 节点 */
if(host.__fontIO){ try{ host.__fontIO.disconnect(); }catch(e){} host.__fontIO = null; }
const nodes = host.querySelectorAll(".fprev[data-font-family]");
if(!nodes.length) return;
const reveal = (el)=>{
  const ff = el.getAttribute("data-font-family");
  if(ff){ el.style.fontFamily = ff; el.removeAttribute("data-font-family"); }
};
if(typeof IntersectionObserver === "function"){
  const io = new IntersectionObserver((entries)=>{
    for(let i = 0; i < entries.length; i++){
      if(entries[i].isIntersecting){
        reveal(entries[i].target);
        io.unobserve(entries[i].target);
      }
    }
  }, { rootMargin: "120px 0px" });
  host.__fontIO = io;
  for(let i = 0; i < nodes.length; i++) io.observe(nodes[i]);
}else{
  for(let i = 0; i < nodes.length; i++) reveal(nodes[i]);
}
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
window.observeFontPreviews = observeFontPreviews;
window.setFontUI = (id)=>{
try{
  if(typeof RP_FONT !== "undefined" && RP_FONT.apply(id) == null){ rpToast("字体保存失败，请重试"); return; }
}catch(e){ console.warn('[fusheng]', e && e.message || e); rpToast("字体保存失败，请重试"); return; }
__chatPerfInvalidate();
const box = document.getElementById("fontcardsbox");
if(box){ box.innerHTML = fontCardsHTML(); observeFontPreviews(box); } else showSettings();
};
function fontCardsHTML(){
try{
if(typeof RP_FONT === "undefined") return "";
const cur = RP_FONT.get();
return `<div class="themerow" style="margin-top:8px">` + RP_FONT.SETS.map(f=>{
const ff = f.serif.replace(/"/g,"'");
const eager = (cur === f.id || f.id === "default");
const fAttr = eager ? `style="font-family:${ff}"` : `data-font-family="${esc(ff)}"`;
return `
<div class="themecard${cur===f.id?" on":""}" onclick="setFontUI('${jq(f.id)}')">
<div class="fprev" ${fAttr}>浮生夜话</div>
<div class="tname">${esc(f.name)}</div><div class="tdesc">${esc(f.desc)}</div></div>`;
}).join("") + `</div>`;
}catch(e){ return ""; }
}
/* ============ 字号缩放（P0-28：--fs 文本倍率） ============
   旧实现是 documentElement.style.zoom，zoom 会把布局视口一起等比缩小
   （360px 视口在 1.3 档下有效宽度仅 277px，底栏"蒸馏"折成两行），
   且 position:fixed / env() 各引擎行为不一致。改为只缩 font-size：
   所有字号写成 calc(Npx * var(--fs))，布局盒子（padding/高度/宽度）不动。*/
const FONT_SCALES = [0.9, 1, 1.15, 1.3];
/* W4 字号键归一：唯一事实源 nd_font_scale；存量旧键 nd_fontscale 仅在全局键无值时兜底
   （迁移写回新键并即删旧键，脏值不迁）。与 soul_p.fontScale / index.html 首屏同口径。 */
function getFontScale(){
  let raw = null;
  try{ raw = localStorage.getItem("nd_font_scale"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(raw == null){
    let old = null;
    try{ old = localStorage.getItem("nd_fontscale"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    if(old != null && old !== "" && !isNaN(parseFloat(old))){
      raw = old;
      try{ localStorage.setItem("nd_font_scale", old); localStorage.removeItem("nd_fontscale"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    }
  }
  const v = parseFloat(raw);
  return FONT_SCALES.indexOf(v) >= 0 ? v : 1;   /* 只认设置页给的档位，脏值回落 1 */
}
function applyFontScale(){ try{ document.documentElement.style.setProperty("--fs", String(getFontScale())); }catch(e){ console.warn('[fusheng]', e && e.message || e); } }
window.setFontScale = (v)=>{
  /* 和 getFontScale 的档位白名单同口径：脏值/越档归一为 1，存储值与实际生效值不再分叉 */
  const n = Number(v);
  const use = FONT_SCALES.indexOf(n) >= 0 ? n : 1;
  try{ localStorage.setItem("nd_font_scale", String(use)); }
  catch(e){ console.warn('[fusheng]', e && e.message || e); rpToast("字号保存失败，请重试"); return false; }
  applyFontScale();
  __chatPerfInvalidate();
  const box = document.getElementById("fontscalebox");
  if(box) box.innerHTML = fontScaleCardsHTML(); else showSettings();
};
function fontScaleCardsHTML(){
  const fs = getFontScale();
  const opts = [[0.9,"小"],[1,"标准"],[1.15,"大"],[1.3,"特大"]];   /* 与 FONT_SCALES 同档（2026-12-04 补小档，四档齐） */
  return `<div class="chiprow" data-xfade style="margin-top:8px">` + opts.map(o=>
    `<button class="pickchip${fs===o[0]?" on":""}" onclick="setFontScale(${jq(o[0])})">${o[1]}</button>`).join("") + `</div>`;
}
/* 选人页快捷条：签到 + 成就（把藏在设置里的游玩入口浮上来） */
function dailyStripHTML(){
  try{
    const hasCk = typeof RP_CHECKIN!=="undefined", hasAc = typeof RP_ACHV!=="undefined";
    if(!hasCk && !hasAc) return "";
    const done = hasCk && RP_CHECKIN.hasToday();
    const st = hasCk ? RP_CHECKIN.streak() : 0;
    const acCount = hasAc ? RP_ACHV.count() : null;
    const ac = hasAc ? (acCount === null ? "记录读取失败" : `${acCount}/${RP_ACHV.DEFS.length}`) : "";
    return `<div class="dailystrip">`
      + (hasCk ? `<button class="ds${done?" done":""}" onclick="checkinQuick()">${icon("calendar",14)} ${done?"今日已签到 ✓":"签到"+(st?` · 连${st}天`:"")}</button>` : "")
      + (hasAc ? `<button class="ds" onclick="showAchv('picker')">${icon("star",14)} 成就 ${ac} ›</button>` : "")
      + `</div>`;
  }catch(e){ return ""; }
}
window.checkinQuick = ()=>{
  try{
    const r = RP_CHECKIN.checkin();
    if(r && r.ok === false){ rpToast(r.error || "签到保存失败"); return; }
    if(r && r.isNew) rpToast(`签到成功，已连续 ${r.streak} 天`);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  showChatPicker();
};
/* P2 每日签到 */
window.CHECKIN_M = 0;
function checkinCardHTML(){
if(typeof RP_CHECKIN === "undefined") return "";
const now = new Date();
const off = window.CHECKIN_M || 0;
const base = new Date(now.getFullYear(), now.getMonth() + off, 1);
const y = base.getFullYear(), m = base.getMonth();
const cells = RP_CHECKIN.monthCells(y, m);
const signed = RP_CHECKIN.signedSet(y, m);
const done = RP_CHECKIN.hasToday();
const st = RP_CHECKIN.streak(), tot = RP_CHECKIN.total();
let cal = `<div class="calhead"><button class="btn ghost sm" onclick="checkinMonth(-1)">‹ 上月</button>`
+ `<b>${y} 年 ${m + 1} 月</b><button class="btn ghost sm" onclick="checkinMonth(1)">下月 ›</button></div>`;
cal += `<div class="calgrid">` + ["一","二","三","四","五","六","日"].map(w=>`<div class="calcell wk">${w}</div>`).join("") + `</div>`;
cal += `<div class="calgrid">` + cells.map(d=>{
if(d == null) return `<div class="calcell pad"></div>`;
const cls = "calcell" + (signed[d] ? " signed" : "") + (off === 0 && d === now.getDate() ? " today" : "");
return `<div class="${cls}">${d}</div>`;
}).join("") + `</div>`;
return `<div class="setcard"><h3>${icon("calendar",16)} 每日签到</h3>`
+ `<div class="kv">连续签到 <b style="color:var(--gold)">${st}</b> 天 · 累计 ${tot} 天${done ? " · 今日已签到" : ""}</div>`
+ `<div class="btnrow" style="margin-top:8px"><button class="btn"${done ? " disabled" : ""} onclick="checkinUI()">${done ? "今日已签到 ✓" : "签到"}</button></div>`
+ cal + `<div class="hint">纯本地纪念，无货币无奖励。</div></div>`;
}
window.checkinUI = ()=>{
let r = null;
try{ r = RP_CHECKIN.checkin(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(r && r.ok === false){ rpToast(r.error || "签到保存失败"); return; }
if(r && r.isNew){ try{ rpToast(`签到成功，已连续 ${r.streak} 天`); }catch(e){ console.warn('[fusheng]', e && e.message || e); } }
showSettings();
};
window.checkinMonth = (d)=>{ window.CHECKIN_M = (window.CHECKIN_M || 0) + d; showSettings(); };
window.showAchv = (from)=>{
window._achvFrom = (from==="picker") ? "picker" : "settings";
const backFn = window._achvFrom==="picker" ? "showChatPicker()" : "showSettings()";
__backAction = ()=>{ if(window._achvFrom==="picker") showChatPicker(); else showSettings(); };
const achvCount = RP_ACHV.count();
titleEl.textContent = "成就"; subEl.textContent = achvCount === null ? "成就记录读取失败，原记录未修改" : `已解锁 ${achvCount}/${RP_ACHV.DEFS.length}`;
document.body.classList.remove("chatmode","immersive"); /* P2-1: 切页同时清 immersive, 不留残 */
view.innerHTML = `<button class="back" onclick="${backFn}">${icon("back")} 返回${window._achvFrom==="picker"?"选人":"设置"}</button>
<button class="btn" onclick="showEndingAlbum()">结局图鉴 ›</button>
<div class="hint">本地记录, 无数值无排行, 纯粹纪念。</div>`
+ RP_ACHV.list().map(a=>`<div class="card ${a.unlocked?"":"dimmed"}"><div class="row"><div class="avatar">${icon(a.icon,20)}</div>
<div><div class="name">${esc(a.name)} ${a.unlocked?"":`<span class="badge">${a.unlocked===null?"读取失败":"未解锁"}</span>`}</div>
<div class="kv">${esc(a.desc)}${a.unlocked&&a.ts?` · ${new Date(a.ts).toLocaleDateString("zh-CN")}`:""}</div></div></div></div>`).join("")
+ `<div style="height:40px"></div>`;
window.scrollTo(0,0);
};

/* ============ P1-7: 纯前端 PIN 应用锁 ============ */
window.pinUnlockScreen = ()=>{
return new Promise((resolve)=>{
if(typeof RP_PIN==="undefined" || !RP_PIN.has()){ resolve(true); return; }
const ov = document.createElement("div");
ov.id = "pinlock"; ov.className = "pinlock";
let digits = "";
const dots = ()=> [0,1,2,3].map(i=>`<span class="pdot${i<digits.length?" on":""}"></span>`).join("");
const render = ()=>{
ov.innerHTML = `<div class="pin-box">
<div class="pin-title">${icon("lock",20)} 应用已锁定</div>
<div class="pin-dots">${dots()}</div>
<div class="pin-pad">${[1,2,3,4,5,6,7,8,9,"",0,"del"].map(k=>
k==="" ? `<span></span>`
: k==="del" ? `<button class="pkey" data-k="del">⌫</button>`
: `<button class="pkey" data-k="${k}">${k}</button>`).join("")}</div>
<div class="pin-msg" id="pinMsg"></div>
<div class="pin-warn">忘记 PIN 只能清除全部数据，没有找回途径</div>
<button class="pin-wipe" id="pinWipe">清除全部数据</button>
</div>`;
ov.querySelectorAll(".pkey").forEach(b=>b.addEventListener("click", ()=>press(b.getAttribute("data-k"))));
const w = ov.querySelector("#pinWipe"); if(w) w.addEventListener("click", wipe);
};
const msg = (t)=>{ const m = ov.querySelector("#pinMsg"); if(m) m.textContent = t; };
const press = async (k)=>{
if(RP_PIN.lockRemain() > 0) return;
if(k==="del"){ digits = digits.slice(0,-1); render(); return; }
if(digits.length >= 4) return;
digits += k;
if(digits.length < 4){ render(); return; }
render();
const ok = await RP_PIN.verify(digits);
if(ok){ RP_PIN.resetFails(); document.body.classList.remove("pinlocked"); ov.remove(); resolve(true); return; }
const r = RP_PIN.fail();
digits = "";
if(r.locked){ msg("连续错误 5 次, 锁定 1 分钟"); lockCount(); }
else { render(); msg(`PIN 错误，还剩 ${r.left} 次机会`); } /* 先重建再写提示：render 会重写 #pinMsg，反过来提示会一闪即没 */
};
const lockCount = ()=>{
const remain = RP_PIN.lockRemain();
if(remain <= 0){ msg(""); render(); return; }
msg(`已锁定, ${Math.ceil(remain/1000)} 秒后重试`);
setTimeout(lockCount, 1000);
};
const wipe = async ()=>{
/* 锁屏层 z-lock=120 高于弹窗 z-modal=60, 两道确认须传 z 顶层, 否则弹在锁屏底下看不见 */
if(!(await uiConfirm("清除全部数据",
  "确定清除全部数据吗？<br>所有聊天记录、记忆、角色卡、存档都会被删除, <b>不可恢复！</b>",
  "清除全部数据", {z:130}))) return;
if(!(await uiConfirm("最后确认", "真的要清空一切吗？<b>此操作不可恢复！</b>", "确认清空", {z:130}))) return;
/* 必须走统一执行器：只 localStorage.clear() 会留下 IDB 整库和原生 ndblob 文件，
 * 重启后数据"隐身"但仍可被恢复，与"不可恢复"承诺不符。 */
if(typeof window.__wipeAllData === "function"){
  window.__wipeAllData({clearAll:true, reload:true});
}else{
  try{ localStorage.clear(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  location.reload();
}
};
document.body.appendChild(ov);
document.body.classList.add("pinlocked");
render();
if(RP_PIN.lockRemain() > 0) lockCount();
});
};
function renderPinSettings(){
const box = document.getElementById("pinset"); if(!box) return;
if(typeof RP_PIN==="undefined"){ box.innerHTML = `<div class="hint">PIN 模块未加载</div>`; return; }
if(!RP_PIN.has()){
box.innerHTML = `<div class="field"><label>设置 4 位数字 PIN</label>
<div class="pinrow"><input id="pin_new1" type="password" inputmode="numeric" maxlength="4" placeholder="••••">
<input id="pin_new2" type="password" inputmode="numeric" maxlength="4" placeholder="再输一次"></div></div>
<div class="btnrow"><button class="btn" onclick="pinSet()">设置 PIN 锁</button></div>
<div class="hint">忘记 PIN 只能清除全部数据，没有找回途径。</div>`;
}else{
box.innerHTML = `<div class="kv">应用锁已开启${RP_PIN.lockRemain()>0?" · 当前锁定中":""}</div>
<div class="btnrow" style="margin-top:8px"><button class="btn ghost" onclick="pinChangeUI()">修改 PIN</button>
<button class="btn ghost" onclick="pinRemoveUI()">关闭应用锁</button></div>
<div id="pinchange" style="margin-top:8px"></div>`;
}
}
window.pinSet = async ()=>{
const a = (document.getElementById("pin_new1").value||"").trim();
const b = (document.getElementById("pin_new2").value||"").trim();
if(a !== b){ rpToast("两次输入不一致"); return; }
try{ await RP_PIN.set(a); rpToast("应用锁已开启"); renderPinSettings(); }
catch(e){ rpToast(e.message); }
};
window.pinChangeUI = ()=>{
const box = document.getElementById("pinchange"); if(!box) return;
box.innerHTML = `<div class="field"><label>旧 PIN</label>
<input id="pin_old" type="password" inputmode="numeric" maxlength="4" placeholder="••••" style="width:90px"></div>
<div class="field"><label>新 PIN</label>
<div class="pinrow"><input id="pin_ch1" type="password" inputmode="numeric" maxlength="4" placeholder="••••">
<input id="pin_ch2" type="password" inputmode="numeric" maxlength="4" placeholder="再输一次"></div></div>
<div class="btnrow"><button class="btn" onclick="pinChangeDo()">确认修改</button></div>`;
};
window.pinChangeDo = async ()=>{
const old = (document.getElementById("pin_old").value||"").trim();
const a = (document.getElementById("pin_ch1").value||"").trim();
const b = (document.getElementById("pin_ch2").value||"").trim();
if(!(await RP_PIN.verify(old))){ rpToast("旧 PIN 不正确"); return; }
if(a !== b){ rpToast("两次输入不一致"); return; }
try{ await RP_PIN.set(a); rpToast("PIN 已修改"); renderPinSettings(); }
catch(e){ rpToast(e.message); }
};
window.pinRemoveUI = async ()=>{
const old = await uiPrompt("关闭应用锁", "输入当前 PIN 以关闭应用锁:", "",
  { type:"password", inputmode:"numeric", maxlength:4, placeholder:"••••" });
if(old === null) return;
if(await RP_PIN.verify(old)){ RP_PIN.clear(); rpToast("应用锁已关闭"); renderPinSettings(); }
else rpToast("PIN 不正确");
};

/* ============ P1-4: 聊天记录搜索(单聊/群聊/穿越通用, 大小写不敏感, 关键词高亮, n/总数, 上下跳转) ============ */
let SEARCH = {active:false, q:"", hits:[], cur:-1, arcHits:0};
/* P2-1: 搜索命中自动展开只记内存（按 mid），不写历史——否则搜过的长消息会永久展开。
 * 挂在 window 上供 app_msgmenu.js 的 foldToggle 手动收起时同步清除。 */
window.__searchUnfold = new Set();
window.toggleChatSearch = (force)=>{
SEARCH.active = force!=null ? !!force : !SEARCH.active;
if(!SEARCH.active){ SEARCH.q=""; SEARCH.hits=[]; SEARCH.cur=-1; }
renderChatSearch();
if(SEARCH.active){ const i = document.getElementById("cs_input"); if(i) i.focus(); }
else renderChat(false, {noAnim:true});
};
function searchHits(){
const h = getHistSafe(chatHistKey());
const q = SEARCH.q.trim().toLowerCase();
SEARCH.hits = [];
SEARCH.arcHits = 0;
if(!q) return;
for(let i=0;i<h.length;i++){
const m = h[i];
const txt = ((m.speaker?m.speaker+"：":"") + String(m.content||"")).toLowerCase();
if(txt.indexOf(q)>=0) SEARCH.hits.push(i);
}
/* PF-5b2: 归档命中数（只计数，不改 SEARCH.hits 的 h 下标语义） */
try{
if(typeof RP_CHATARC !== "undefined" && RP_CHATARC && typeof RP_CHATARC.searchCount === "function")
SEARCH.arcHits = RP_CHATARC.searchCount(chatHistKey(), SEARCH.q) || 0;
}catch(e){ SEARCH.arcHits = 0; console.warn('[fusheng]', e && e.message || e); }
}
function hlSearchRaw(text){ // 先在原文里插占位符, md() 之后再还原成 <mark>(避免破坏 HTML 标签)
if(!SEARCH.active || !SEARCH.q.trim()) return text;
try{
const q = SEARCH.q.trim().replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
return String(text).replace(new RegExp(q,"gi"), m=>"\u0001"+m+"\u0002");
}catch(e){ return text; }
}
function hlRestore(html){
if(!SEARCH.active || !SEARCH.q.trim()) return html;
return String(html).split("\u0001").join("<mark>").split("\u0002").join("</mark>");
}
/* 搜索跳转前确保命中消息展开（aibox P1）：展开态只记内存集合（按 mid），不写历史，
 * 否则搜索过的长消息会被持久化成永久展开（P2-1）。历史必须走 getHist（直读 localStorage
 * 会被 RP_STORE 影子盖住）；读失败绝不写（P0-3）。 */
function ensureHitUnfolded(){
try{
  const idx = SEARCH.hits[SEARCH.cur];
  if(idx == null) return;
  const k = chatHistKey();
  let h = null;
  try{ h = getHist(k); }catch(e){ return; }
  if(!Array.isArray(h)) return;
  const m = h[idx];
  if(!m || m.ghost || m.foldOpen) return;
  /* 原文长度近似（≥剥离后正文）：只会多判折叠，多置展开对不折叠消息无副作用 */
  if(String(m.content || "").length <= 600) return;
  window.__searchUnfold.add(String(m.mid || m.id || idx));
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
window.chatSearchInput = (v)=>{
SEARCH.q = v;
searchHits();
SEARCH.cur = SEARCH.hits.length ? 0 : -1;
if(SEARCH.cur >= 0) ensureHitUnfolded();
renderChat(false, {noAnim:true});
updateSearchBar();
if(SEARCH.cur>=0) scrollToHit();
};
window.chatSearchGo = (dir)=>{
if(!SEARCH.hits.length) return;
SEARCH.cur = (SEARCH.cur + dir + SEARCH.hits.length) % SEARCH.hits.length;
ensureHitUnfolded();
renderChat(false, {noAnim:true});
updateSearchBar();
scrollToHit();
};
function scrollToHit(){
const idx = SEARCH.hits[SEARCH.cur];
if(idx==null) return;
const el = document.getElementById("smsg-"+idx);
if(!el) return;
/* DOM 兜底：持久化失败时仅本次显示展开（不写历史），按钮文案同步 */
try{
  const f = el.querySelector(".foldable.collapsed");
  if(f){ f.classList.remove("collapsed"); const b = f.querySelector(".foldtoggle"); if(b) b.textContent = "收起"; }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(el.scrollIntoView){ markProgScroll(); el.scrollIntoView({block:"center"}); }
}
function updateSearchBar(){
const n = document.getElementById("cs_num");
if(n){
let t = (SEARCH.cur>=0?SEARCH.cur+1:0) + "/" + SEARCH.hits.length;
if(SEARCH.arcHits > 0) t += " +归档" + SEARCH.arcHits;
n.textContent = t;
}
}
/* CG 定格自动落图回挂（2026-11-24）：rp 层生成完发 rp-cgimg 事件，
 * 这里按 mid 找到消息挂图、落盘；是当前打开的聊天才重渲染。
 * 图鉴留底 nd_cg_art_v1（cgId -> 图引用，上限 30 条 FIFO）。 */
try{ window.addEventListener("rp-cgimg", (ev)=>{
try{
const d = JSON.parse(JSON.stringify((ev && ev.detail) || {}));
if(!d.img || !d.runId || !d.mid) return;
const key = `nd_chat_${d.runId}_${d.name||""}`;
const target = h=>h.find(x=>x && String(x.mid||x.id||"") === String(d.mid));
const revision = m=>(typeof RP_SCENEIMG !== "undefined" && RP_SCENEIMG.revisionIdOf)
  ? RP_SCENEIMG.revisionIdOf(m) : String(m.revisionId || "");
const original = target(getHist(key));
if(!original) return;
const currentRevision = revision(original);
if(d.boundRevisionId && String(d.boundRevisionId) !== currentRevision) return;
const put = (stored)=>{
const h = JSON.parse(JSON.stringify(getHist(key))), m = target(h);
if(!m || revision(m) !== currentRevision) return;
let storedRef = stored;
try{
if(typeof RP_IMGSTORE !== "undefined" && RP_IMGSTORE && typeof RP_IMGSTORE.store === "function")
storedRef = RP_IMGSTORE.store(stored, {kind: "image", name: d.cgId ? ("cg-" + String(d.cgId)) : "cg"});
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
m.cgImg = storedRef; if(d.cgId) m.cgId = d.cgId;
m.cgBinding = {boundRevisionId: String(d.boundRevisionId || currentRevision || ""), status: "valid",
  kind: "cg", viewContext: d.viewContext || {}};
m.cgImgStatus = "valid";
try{ if(typeof RP_IMAGEPACK !== "undefined" && RP_IMAGEPACK && typeof RP_IMAGEPACK.issue === "function"){
  m.imgPackId = RP_IMAGEPACK.issue({ kind:"cg", ref:storedRef, cgId:d.cgId || "", runId:d.runId || "", name:d.name || "" });
} }catch(e){ console.warn('[fusheng]', e && e.message || e); }
try{ if(typeof markFreshImg === "function"){ markFreshImg(stored); markFreshImg(storedRef); } }catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(typeof window.capChatImgs === "function") window.capChatImgs(h);
const result = saveHist(key, h);
if(result && result.ok === false) return;
if(d.cgId){
const galleryBinding = m.cgBinding;
/* 图鉴留底走 RP_STORE（大键落 IDB/文件层，避免多聊图片副本挤爆 LS 配额）；
 * 无 RP_STORE 的纯单测/降级环境才回落 localStorage。 */
const __CG_ART_KEY = "nd_cg_art_v1";
const __mergeCgArt = (raw) => {
  const map = raw === null ? {} : (()=>{ try{return JSON.parse(raw);}catch(e){ try{ localStorage.setItem(__CG_ART_KEY+"::corrupt::"+Date.now(), String(raw)); }catch(_e){} return {}; } })();
  if(!map || typeof map !== 'object' || Array.isArray(map)) throw Error('invalid gallery');
  delete map[d.cgId];
  Object.defineProperty(map,d.cgId,{enumerable:true,configurable:true,value:{v:2,ref:storedRef,meta:galleryBinding}});
  const keys = Object.keys(map); while(keys.length > 30) delete map[keys.shift()];
  return JSON.stringify(map);
};
try{
  if(typeof RP_STORE !== "undefined" && RP_STORE && typeof RP_STORE.getItemAsync === "function" && typeof RP_STORE.setItemAsync === "function"){
    const prevChain = window.__cgArtWriteChain || Promise.resolve();
    window.__cgArtWriteChain = prevChain.catch(()=>{}).then(function(){ return RP_STORE.getItemAsync(__CG_ART_KEY, {strict:true}).then(function(raw){
      const next = __mergeCgArt(raw); return RP_STORE.setItemAsync(__CG_ART_KEY, next).then(function(){ try{ window.__galleryArtRaw = next; }catch(e){} });
    }); }).catch(function(e){ console.warn('[fusheng]', e && e.message || e); });
  } else {
    const raw = localStorage.getItem(__CG_ART_KEY);
    const next = __mergeCgArt(raw); localStorage.setItem(__CG_ART_KEY, next);
    try{ window.__galleryArtRaw = next; }catch(e){}
  }

}catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
if(key === chatHistKey()){ __chatRenderSig = null; renderChat(); }
};
if(typeof d.img === "string" && d.img.indexOf("data:image/") === 0 && typeof window.shrinkImgForStore === "function")
window.shrinkImgForStore(d.img).then(put,()=>put(d.img)).catch(e=>console.warn('[cg]',e.message));
else put(d.img);
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
}); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
function renderChatSearch(){
const bar = document.getElementById("chatsearch");
if(!bar) return;
if(!SEARCH.active){ bar.innerHTML = ""; return; }
if(bar.innerHTML.indexOf("cs_input")>=0) return; // 输入中不重建, 保住焦点
bar.innerHTML = `<div class="csbar">`
+ `<input id="cs_input" placeholder="搜索聊天记录" value="${esc(SEARCH.q)}" oninput="chatSearchInput(this.value)">`
+ `<span class="cs-num" id="cs_num">0/0</span>`
+ `<button onclick="chatSearchGo(-1)" title="上一个">‹</button>`
+ `<button onclick="chatSearchGo(1)" title="下一个">›</button>`
+ `<button onclick="toggleChatSearch(false)" title="关闭">${icon("x",14)}</button></div>`;
}
/* ============ P2: 打字机效果（AI 回复逐字呈现，可打断） ============ */
let TW = {timer:null, key:"", idx:-1, mid:""};
/* 会话内「已见过」登记：histKey -> Set(末条 AI 消息标识)。进一个已有聊天时先把
 * 现存消息登记为已见、绝不重播打字机——旧逻辑只靠内存里的 TW.key 防重播，冷启动
 * 后 key 为空，每次打开聊天都会把最后一条 AI 消息从空气泡重新逐字打一遍
 * （长文 ~110 帧 × 45ms ≈ 5 秒，气泡 innerHTML 反复重写 = 用户实报的「打开就狂闪」）。
 * 本会话内新到达的消息（新开局的开场白、刚收到的回复）不在登记里，照常播放。 */
let __twSeenChats = {};
let __twSettledMid = "";
const __motionSeenMessages = new Map();
function twStop(){ if(TW.timer){ cancelAnimationFrame(TW.timer); TW.timer = null; }
try{ if(typeof streamFollowEnd === "function") streamFollowEnd(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
try{
if(typeof document !== "undefined"){
document.body.classList.remove("tw-active");
const tys = document.querySelectorAll(".msg.typing");
for(let i=0;i<tys.length;i++) tys[i].classList.remove("typing");
}
}catch(e){ console.warn('[fusheng]', e && e.message || e); } }
/* 立即打断完成：停掉定时器并整页重渲染出全文 */
window.twFinish = ()=>{ if(!TW.timer) return; __twSettledMid = TW.mid; twStop(); __chatRenderSig = null; renderChat(); };
function twStart(idx, bodyText, cardHTML, mid){
const log = $("#chatlog"); if(!log) return;
const frames = (typeof RP_TYPEWRITER!=="undefined") ? RP_TYPEWRITER.progressFrames(bodyText) : [bodyText];
/* 打字机逐帧出的是「已格式化」的前缀：md + 旁白/对白分排随揭示即时成型。
 * 帧数固定（长文约 110 帧），每帧解析的是单调增长的前缀，总成本 O(n×帧数)；
 * 不再走「动画期纯文本、播完一次性成型」——那条路会让长回复先裸文本再重排。 */
let fi = 0, lastTime = null, accumulator = 0;
const originKey = chatHistKey();
/* P0-1：非网络打字机也使用同一轮跟随锁；开始时只读取一次贴底意图。 */
if(typeof streamFollowBegin === "function") streamFollowBegin(log);
let followIntent = typeof streamFollowCanFollow === "function" ? streamFollowCanFollow(log) : chatNearBottom(48);
TW.idx = idx;
TW.mid = mid || "";
/* 首帧立即置空+光标，避免 45ms 后才改造成的全文闪烁 */
const el0 = document.getElementById("smsg-"+idx);
if(el0){
const b0 = el0.querySelector(".bubble");
/* 分排（segd）从第一帧就保留：半截文本也按当前内容即时分块，绝不再摘掉样式
 * 退化成纯文本等播完重排。 */
if(b0) b0.innerHTML = `<span class="twcur"></span>`;
/* 播放态瘦身：摘阴影 + 冻结背景呼吸（见 ui42.css .msg.typing）——带模糊阴影的文字
 * 每帧整段重栅格、底下背景还在呼吸缩放，真机上就是闪个不停（用户定位） */
el0.classList.add("typing"); }
try{ document.body.classList.add("tw-active"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
previousTop = log.scrollTop;
const step = (time)=>{
if(chatHistKey() !== originKey){ twStop(); return; }
if(document.hidden){ window.twFinish(); return; }
if(typeof motionReduced === "function" && motionReduced()){ window.twFinish(); return; }
if(lastTime === null) lastTime = time;
accumulator += Math.max(0, time - lastTime); lastTime = time;
const advance = Math.floor(accumulator / 45);
if(!advance){ TW.timer = requestAnimationFrame(step); return; }
accumulator -= advance * 45;
fi += advance;
if(typeof streamFollowObserveScroll === "function") streamFollowObserveScroll(log);
const follow = typeof streamFollowCanFollow === "function" ? streamFollowCanFollow(log) : followIntent;
const done = fi >= frames.length;
const el = document.getElementById("smsg-"+idx);
/* P2-3: idx 漂移（播放中插入/删除消息）——元素没了，或该位置已被别的消息顶替：
   停掉定时器并整页重渲染，从历史补出剩余全文，不许永久停在半截/光标帧 */
if(!el || (TW.mid && el.dataset && el.dataset.mid !== TW.mid)){ twStop(); __chatRenderSig = null; renderChat(); return; }
const bub = el.querySelector(".bubble");
if(bub){
const partial = frames[Math.min(fi, frames.length-1)];
/* P0-2：已闭合段落增量解析，未闭合尾段只更新一个 text node。完成时才做一次完整解析。 */
if(typeof streamRenderIncremental === "function") streamRenderIncremental(bub, partial);
else bub.textContent = partial;
if(done){
  if(typeof streamRenderFinalize === "function") streamRenderFinalize(bub, bodyText, cardHTML);
  else bub.innerHTML = hlRestore(md(hlSearchRaw(bodyText))) + cardHTML;
}
}
if(follow){
  if(typeof streamFollowMarkProgrammatic === "function") streamFollowMarkProgrammatic(log); else markProgScroll();
  if(typeof log.scrollTo === "function") log.scrollTo({top:log.scrollHeight, behavior:"auto"}); else log.scrollTop = log.scrollHeight;
}
previousTop = log.scrollTop;
if(done){ __twSettledMid = TW.mid; twStop(); __chatRenderSig = null; renderChat(); /* M4: 播完重渲染（清签名强制真重建：挂长消息折叠结构等静态外壳；正文格式已在播放期成型，不会重排） */ }
else TW.timer = requestAnimationFrame(step);
};
TW.timer = requestAnimationFrame(step);
}
try{ document.addEventListener("visibilitychange",()=>{ if(document.hidden && TW.timer) window.twFinish(); }); }catch(e){}
/* v37 性能: 渲染签名——数据未变时跳过全量重建。
 * 发一条消息的流程会调 renderChat 3+ 次（用户消息入库后 / AI 入库后 / finally），
 * 其中多次传入的是同一份历史；原先每次都 md() 逐条解析 + 整体替换 innerHTML。 */
let __chatRenderSig = null;
/* 转场分批上屏代次：新的整页重建自增，旧批次的 idle 回调据此作废。 */
let __chatBatchGen = 0;
/* perfcache: 每条消息格式化结果缓存（按消息签名+渲染环境签名）。
 * 整页重绘/历史回填时只重跑变更消息的 markdown/正则；编辑/删除/搜索/设置变化(字号/主题/
 * 毛玻璃/字体/阴影/分排/ST正则)都会改签名，绝不串旧样式。 */
const __chatMsgCache = new Map();
const __CHAT_MSG_CACHE_LIMIT = 8000;
function __chatCacheGet(key){ return __chatMsgCache.get(key); }
function __chatCacheSet(key, html){
  if(!key) return;
  if(__chatMsgCache.has(key)) __chatMsgCache.delete(key);
  __chatMsgCache.set(key, html);
  while(__chatMsgCache.size > __CHAT_MSG_CACHE_LIMIT){
    const first = __chatMsgCache.keys().next().value;
    __chatMsgCache.delete(first);
  }
}
function __chatCacheClear(){ try{ __chatMsgCache.clear(); }catch(e){} }
function __chatPerfInvalidate(){ __chatCacheClear(); __chatRenderSig = null; }
function __chatLsVal(k){ try{ return localStorage.getItem(k) || ""; }catch(e){ return ""; } }
function __chatSafeJson(x){ try{ return JSON.stringify(x == null ? null : x) || ""; }catch(e){ return String(x); } }
function __chatHashStr(s){
  s = String(s == null ? "" : s);
  let h1 = 5381, h2 = 52711;
  for(let j=0;j<s.length;j++){ const ch = s.charCodeAt(j); h1 = ((h1 * 33) ^ ch) >>> 0; h2 = ((h2 * 31) + ch) >>> 0; }
  return s.length + "." + h1.toString(36) + "." + h2.toString(36);
}
function __chatStDepthDependent(){
  try{
    if(typeof RP_ST_REGEX !== "undefined"){
      const p = (typeof resolveStPreset === "function") ? resolveStPreset() : null;
      let ss = (p && p.regexScripts) ? ((typeof RP_PRESET !== "undefined" && RP_PRESET.effectiveRegexScripts) ? RP_PRESET.effectiveRegexScripts(p) : p.regexScripts.slice()) : [];
      ss = ss.filter(r => r && !r.disabled);
      if(typeof RP_CARD_REGEX !== "undefined" && RP_CARD_REGEX.currentScripts){
        const cs = RP_CARD_REGEX.currentScripts();
        if(cs && cs.length) ss = ss.concat(cs);
      }
      for(let i=0;i<ss.length;i++){
        const r = ss[i];
        if(r && !r.disabled && r.markdownOnly === true && (r.minDepth != null || r.maxDepth != null)) return true;
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return false;
}
function __chatStRegexEnvSig(){
  try{
    if(typeof RP_ST_REGEX !== "undefined"){
      const p = (typeof resolveStPreset === "function") ? resolveStPreset() : null;
      let ss = (p && p.regexScripts) ? ((typeof RP_PRESET !== "undefined" && RP_PRESET.effectiveRegexScripts) ? RP_PRESET.effectiveRegexScripts(p) : p.regexScripts.slice()) : [];
      ss = ss.filter(r => r && !r.disabled);
      if(typeof RP_CARD_REGEX !== "undefined" && RP_CARD_REGEX.currentScripts){
        const cs = RP_CARD_REGEX.currentScripts();
        if(cs && cs.length) ss = ss.concat(cs);
      }
      return __chatHashStr(__chatSafeJson(ss));
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return "";
}
function __chatRenderEnvSig(k){
  const bits = [String(k || "")];
  try{ bits.push("cm=" + [CHAT.mode||"", CHAT.name||"", CHAT.runId||"", CHAT.travId||"", (CHAT.members||[]).join(",")].join("\u0001")); }catch(e){ bits.push("cm="); }
  try{ bits.push("mac=" + __chatSafeJson(typeof displayMacroNames === "function" ? displayMacroNames() : null)); }catch(e){ bits.push("mac=!"); }
  bits.push("sr=" + (typeof SEARCH !== "undefined" && SEARCH.active ? "1\u0001" + (SEARCH.q||"") + "\u0001" + (SEARCH.cur|0) : "0"));
  try{ bits.push("fs=" + getFontScale()); }catch(e){ bits.push("fs=" + __chatLsVal("nd_font_scale")); }
  try{ bits.push("th=" + ((typeof RP_THEME !== "undefined" && RP_THEME && RP_THEME.get) ? RP_THEME.get() : __chatLsVal("nd_theme_v1"))); }catch(e){ bits.push("th=" + __chatLsVal("nd_theme_v1")); }
  try{ bits.push("ms=" + ((typeof RP_MSGSTYLE !== "undefined" && RP_MSGSTYLE && RP_MSGSTYLE.get) ? RP_MSGSTYLE.get() : __chatLsVal("nd_msgstyle_v1"))); }catch(e){ bits.push("ms=" + __chatLsVal("nd_msgstyle_v1")); }
  try{ bits.push("ts=" + ((typeof RP_TSHADOW !== "undefined" && RP_TSHADOW && RP_TSHADOW.get) ? RP_TSHADOW.get() : __chatLsVal("nd_tshadow_v1"))); }catch(e){ bits.push("ts=" + __chatLsVal("nd_tshadow_v1")); }
  try{ bits.push("ft=" + ((typeof RP_FONT !== "undefined" && RP_FONT && RP_FONT.get) ? RP_FONT.get() : __chatLsVal("nd_fontset_v1"))); }catch(e){ bits.push("ft=" + __chatLsVal("nd_fontset_v1")); }
  try{ bits.push("sg=" + (typeof segDefaultType === "function" ? segDefaultType() : __chatLsVal("nd_seg_default_v1"))); }catch(e){ bits.push("sg=" + __chatLsVal("nd_seg_default_v1")); }
  try{ bits.push("vb=" + (varBlockFoldOn() ? "1" : "0")); }catch(e){ bits.push("vb="); }
  bits.push("st=" + __chatStRegexEnvSig());
  try{
    const __pcCfg = (typeof RP_PCOMMENTS !== "undefined" && RP_PCOMMENTS && typeof RP_PCOMMENTS.loadCfg === "function")
      ? RP_PCOMMENTS.loadCfg() : __chatLsVal("nd_rp_pcomments_cfg_v1");
    bits.push("pc=" + __chatHashStr(__chatSafeJson(__pcCfg)));
  }catch(e){ bits.push("pc="); }
  try{ bits.push("rp=" + ((typeof repickInfo === "function" && repickInfo()) ? "1" : "0")); }catch(e){ bits.push("rp="); }
  try{ bits.push("ob=" + ((typeof __optShuffleBusy !== "undefined" && __optShuffleBusy) ? String(__optShuffleBusy.idx) : "-")); }catch(e){ bits.push("ob=-"); }
  try{ bits.push("mood=" + (typeof chatMoodNow === "function" ? String(chatMoodNow()) : "")); }catch(e){ bits.push("mood="); }
  try{ bits.push("tts=" + ((typeof TTS_PLAY !== "undefined" && TTS_PLAY) ? [TTS_PLAY.key||"", TTS_PLAY.idx, TTS_PLAY.prog||0, TTS_PLAY.startTs||0].join(",") : "-")); }catch(e){ bits.push("tts=-"); }
  return bits.join("|");
}
function __chatMsgBaseSig(m, i){
  m = m || {};
  const parts = [m.mid || m.id || i, m.role || ""];
  /* 内容必须参与签名：只看 length 会让等长编辑/等长重生成被早退吞掉。用双哈希避免拼全文。 */
  const c = String(m.content == null ? "" : m.content);
  parts.push(c.length, __chatHashStr(c));
  parts.push(m.ts || "", m.rating || 0, m.ci || 0, m.mtype || "", m.speaker || "");
  parts.push(m.memHits ? m.memHits.length : 0, m.loreHits ? m.loreHits.length : 0,
    m.candidates ? m.candidates.length : 0,
    m.pcomments ? __chatHashStr(__chatSafeJson(m.pcomments)) : "",
    m.ghost ? 1 : 0, m.proactive ? 1 : 0, m.foldOpen ? 1 : 0,
    m.cgImg ? __chatHashStr(m.cgImg) : "", m.cgId || "",
    m.cgBinding ? __chatSafeJson(m.cgBinding) : "", m.cgImgStatus || "");
  const extras = ["pushNote","stageDiv","ending","stageEnd","fate","digest","scene","studyEntry","wire","_conflicts"];
  for(let k=0;k<extras.length;k++){
    const v = m[extras[k]];
    if(v !== undefined && v !== null) parts.push(extras[k] + "=" + __chatSafeJson(v));
  }
  parts.push("cr=" + (m._conflictResolved ? 1 : 0));
  return parts.join("\u0001");
}
function chatRenderSig(k, h, envSig, baseSigs){
const parts = [envSig || __chatRenderEnvSig(k)];
for(let i=0;i<h.length;i++) parts.push(baseSigs && baseSigs[i] || __chatMsgBaseSig(h[i], i));
return parts.join("|");
}
/* perfcache: 历史批量插入一次提交（真实 DOM 用 DocumentFragment；测试桩缺 API 时回落 innerHTML/insertAdjacentHTML）。 */
function __chatDomCommit(log, html, prepend){
  try{
    if(!log || typeof html !== "string" || !html) return false;
    if(typeof document === "undefined" || !document || typeof document.createDocumentFragment !== "function") return false;
    const tpl = (typeof document.createElement === "function") ? document.createElement("template") : null;
    if(!tpl) return false;
    tpl.innerHTML = html;
    const src = (tpl.content && typeof tpl.content === "object") ? tpl.content : tpl;
    const frag = src === tpl.content ? src : document.createDocumentFragment();
    if(!frag || (frag !== src && typeof frag.appendChild !== "function")) return false;
    let moved = 0;
    if(frag === src){
      if(frag.firstChild != null || (frag.childNodes && frag.childNodes.length)) moved = 1;
    }else if(src && src.firstChild != null){
      while(src.firstChild != null){ frag.appendChild(src.firstChild); moved++; }
    }else if(src && src.childNodes && typeof src.childNodes.length === "number"){
      while(src.childNodes.length){ frag.appendChild(src.childNodes[0]); moved++; }
    }
    if(!moved){
      if(frag && "innerHTML" in frag){ try{ frag.innerHTML = html; moved = 1; }catch(e){ moved = 0; } }
      if(!moved) return false;
    }
    if(prepend){
      if(typeof log.insertBefore === "function" && log.firstChild != null){ log.insertBefore(frag, log.firstChild); return true; }
      if(typeof log.appendChild === "function"){ log.appendChild(frag); return true; }
      return false;
    }
    if(typeof log.replaceChildren === "function"){ log.replaceChildren(frag); return true; }
    if(typeof log.appendChild === "function"){
      if(typeof log.removeChild === "function" && log.firstChild != null){ while(log.firstChild != null) log.removeChild(log.firstChild); }
      else if("innerHTML" in log){ log.innerHTML = ""; }
      log.appendChild(frag);
      return true;
    }
    return false;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); return false; }
}
/* 美化壬: 中式日期分隔文案 —— 农历月日 + 时辰(初/正)。
 * 时辰口径: 每时辰前一小时为初、后一小时为正; 小时为奇数→初、偶数→正(子时 23 初 / 0 正同理)。
 * 农历走 Intl chinese 日历; 日名用传统表(初一…廿三…三十), 不用阿拉伯数字。 */
const __LUNAR_DAYS = ["初一","初二","初三","初四","初五","初六","初七","初八","初九","初十",
  "十一","十二","十三","十四","十五","十六","十七","十八","十九","二十",
  "廿一","廿二","廿三","廿四","廿五","廿六","廿七","廿八","廿九","三十"];
const __SHICHEN = ["子","丑","寅","卯","辰","巳","午","未","申","酉","戌","亥"];
/* Intl 农历格式化器首次构造要加载 ICU 数据（手机档 x6 实测 ~100ms），
 * 原来每条日期分隔都 new 一次；改为模块加载时建好 + 按日期/小时缓存结果，
 * 转场 renderChat 不再付这笔一次性开销。 */
let __lunarFmt = null;
try{ __lunarFmt = new Intl.DateTimeFormat("zh-CN", { calendar:"chinese", month:"long", day:"numeric" }); }catch(e){ __lunarFmt = null; }
const __daySepCache = new Map();
function daySepText(ts){
  const d = new Date(ts);
  if(isNaN(d.getTime())) return "";
  const h = d.getHours();
  const ck = d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate() + "|" + h;
  const cached = __daySepCache.get(ck);
  if(cached) return cached;
  let datePart = "";
  try{
    if(__lunarFmt){
      const parts = __lunarFmt.formatToParts(d);
      let mo = "", dn = 0;
      parts.forEach(p => { if(p.type === "month") mo = p.value; if(p.type === "day") dn = parseInt(p.value, 10); });
      if(mo && dn >= 1 && dn <= 30) datePart = mo + __LUNAR_DAYS[dn - 1];
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!datePart) datePart = (d.getMonth() + 1) + "月" + d.getDate() + "日";
  const sc = __SHICHEN[Math.floor(((h + 1) % 24) / 2)] + "时" + (h % 2 === 1 ? "初" : "正");
  const out = datePart + " · " + sc;
  if(__daySepCache.size > 120) __daySepCache.clear();
  __daySepCache.set(ck, out);
  return out;
}
/* 美化癸: 好感结算数字滚动计数 —— 只动日志里最后一个 .wire-num(即最新一条结算),
 * renderChat 每次重建都会触发, 但只有最后一条会滚, 老 chip 保持静止。 */
const __wireAnimated = new Set();
function animateWireNum(log){
  try{
    if(!log) return;
    const nums = log.querySelectorAll(".wire-num");
    if(!nums.length) return;
    const el = nums[nums.length - 1];
    const from = parseInt(el.getAttribute("data-from"), 10), to = parseInt(el.getAttribute("data-to"), 10);
    if(isNaN(from) || isNaN(to) || from === to) return;
    const mid = el.closest && el.closest("[data-mid]");
    const key = chatHistKey()+"|"+(mid && mid.dataset.mid || "")+"|"+from+"|"+to;
    const still = ()=> (typeof motionReduced === "function" && motionReduced()) ||
      (document.documentElement && document.documentElement.getAttribute && document.documentElement.getAttribute("data-motion") === "still") ||
      !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
    if(still() || __wireAnimated.has(key)){ el.textContent = String(to); return; }
    __wireAnimated.add(key);
    const mult = typeof RP_MOTION !== "undefined" ? RP_MOTION.speedDef(RP_MOTION.get().speed).mult : 1;
    const t0 = performance.now(), dur = 520 * mult;
    const step = (t)=>{
      if(still() || document.hidden || el.isConnected === false){ el.textContent = String(to); return; }
      const p = Math.min(1, (t - t0) / dur);
      el.textContent = String(Math.round(from + (to - from) * (1 - Math.pow(1 - p, 3))));
      if(p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function varBlockFoldOn(){
  try{
    if(typeof getRpCfg === "function"){
      const c = getRpCfg();
      if(c && c.varBlockFold === false) return false;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return true;
}
/* 变量更新块折叠显示准备（AI 消息）：变量块换成占位 token，details HTML 单独返回，
 * 等 md / ST 正则（@@STREGn@@）处理完再回填，避免详情 HTML 被转义或 sanitize 拆坏。
 * 关掉 varBlockFold 时原样返回，不影响既有渲染。 */
function varBlockPrepare(text, role){
  const s = String(text == null ? "" : text);
  if(role !== "assistant" || !varBlockFoldOn() || typeof RP_VARBLOCK === "undefined" || !RP_VARBLOCK.toDisplayTokens)
    return {text: s, blocks: []};
  try{ return RP_VARBLOCK.toDisplayTokens(s); }
  catch(e){ console.warn('[fusheng]', e && e.message || e); return {text: s, blocks: []}; }
}
/* AI 消息正文剥离（常规渲染与打字机共用）：选项卡/Suot 卡 → OOC 存档标记 → 场景协议尾巴。
 * 返回剥净的 body，以及卡片 HTML、OOC 标签、场景卡数据；非 AI 消息原样返回。 */
function stripAssistantBody(m, idx, isLast){
var body = m.content, cardHTML = "", oocTag = null, sceneCard = null;
if(m.role!=="assistant") return {body: body, cardHTML: cardHTML, oocTag: oocTag, sceneCard: sceneCard};
var oc = parseOptCard(m.content);
var ocF = oc || ((typeof parseSuotCard === "function") ? parseSuotCard(m.content) : null)
  || ((typeof parseOptionsCard === "function") ? parseOptionsCard(m.content) : null)
  || ((typeof parseRoleplayCard === "function") ? parseRoleplayCard(m.content) : null);
/* 2026-12-12 普通编号列表兜底：模型没按 small/SUOT 输出时，末尾 1./2./3. 也能成卡 */
if(!ocF && typeof parsePlainOptCard === "function") ocF = parsePlainOptCard(m.content);
if(ocF){ body = m.content.replace(ocF.full, "").trim(); cardHTML = optCardHTML(ocF, isLast, idx); }
oocTag = (typeof parseOocTag === "function") ? parseOocTag(body) : null;
if(oocTag) body = oocTag.rest;
sceneCard = m.scene ? m.scene : null;
if(typeof parseSceneTail === "function"){
var stl = parseSceneTail(body);
if(stl.card){ body = stl.rest; if(!sceneCard) sceneCard = stl.card; }
}
return {body: body, cardHTML: cardHTML, oocTag: oocTag, sceneCard: sceneCard};
}
/* 只记录几何与判定，不记录聊天正文；沿用设置页默认关闭的诊断环形缓冲。 */
function __chatScrollDiag(phase, log, details){
  try{
    if(typeof RP_DIAG === "undefined" || !RP_DIAG.enabled()) return;
    RP_DIAG.record("chat-scroll", Object.assign({phase:phase, top:log.scrollTop,
      height:log.scrollHeight, client:log.clientHeight}, details));
  }catch(e){}
}
/* 聊天历史锚点：整段重建或图片/字体改变高度时，保持当前可见消息在原视口位置。 */
let __chatAnchorCtl = null, __chatAnchorGen = 0, __chatAnchorTimer = 0;
function __chatAnchorRead(log){
  if(!log || typeof log.querySelectorAll !== "function" || typeof log.getBoundingClientRect !== "function") return null;
  try{
    const lr = log.getBoundingClientRect();
    const viewMid = (lr.top + lr.bottom) / 2;
    const nodes = log.querySelectorAll("[data-mid]");
    let first = null, best = null, bestDist = Infinity;
    for(let i=0;i<nodes.length;i++){
      const el = nodes[i], mid = el.getAttribute ? el.getAttribute("data-mid") : "";
      if(!mid || typeof el.getBoundingClientRect !== "function") continue;
      const r = el.getBoundingClientRect();
      if(!first) first = {mid:mid, offset:r.top - lr.top};
      const visibleTop = Math.max(r.top, lr.top), visibleBottom = Math.min(r.bottom, lr.bottom);
      if(visibleBottom <= visibleTop + 1) continue;
      const dist = Math.abs((r.top + r.bottom) / 2 - viewMid);
      if(dist < bestDist){
        bestDist = dist;
        best = {mid:mid, offset:r.top - lr.top};
      }
    }
    return best || first;
  }catch(e){ return null; }
}
function __chatAnchorRestore(log, anchor){
  if(!log || !anchor || typeof log.querySelectorAll !== "function" || typeof log.getBoundingClientRect !== "function") return false;
  try{
    const nodes = log.querySelectorAll("[data-mid]");
    let target = null;
    for(let i=0;i<nodes.length;i++){
      const mid = nodes[i].getAttribute ? nodes[i].getAttribute("data-mid") : "";
      if(mid === anchor.mid){ target = nodes[i]; break; }
    }
    if(!target || typeof target.getBoundingClientRect !== "function") return false;
    const lr = log.getBoundingClientRect(), tr = target.getBoundingClientRect();
    const wanted = log.scrollTop + (tr.top - lr.top - anchor.offset);
    const max = Math.max(0, (log.scrollHeight || 0) - (log.clientHeight || 0));
    const next = Math.max(0, Math.min(max, wanted));
    if(Math.abs(next - log.scrollTop) > 0.5){
      try{ markProgScroll(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
      log.scrollTop = next;
    }
    return true;
  }catch(e){ return false; }
}
function __chatAnchorStop(){
  __chatAnchorGen++;
  if(__chatAnchorTimer){ clearTimeout(__chatAnchorTimer); __chatAnchorTimer = 0; }
  if(!__chatAnchorCtl) return;
  try{ __chatAnchorCtl.log.removeEventListener("scroll", __chatAnchorCtl.onScroll); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{ if(__chatAnchorCtl.ro) __chatAnchorCtl.ro.disconnect(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  __chatAnchorCtl = null;
}
function __chatAnchorStart(log, anchor){
  __chatAnchorStop();
  if(!log || !anchor) return;
  const state = {anchor:anchor, top:log.scrollTop, locked:true};
  const onScroll = ()=>{
    if(state.locked) return;
    if(Math.abs(log.scrollTop - state.top) > 1){
      state.top = log.scrollTop;
      state.anchor = __chatAnchorRead(log) || state.anchor;
    }
  };
  const observe = ()=>{
    if(!state.ro || typeof log.querySelectorAll !== "function") return;
    try{
      state.ro.observe(log);
      log.querySelectorAll("[data-mid], [data-mid] img").forEach(el=>state.ro.observe(el));
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  };
  const ro = typeof ResizeObserver === "function" ? new ResizeObserver(()=>{
    /* ResizeObserver 回调里的 scrollTop 变化来自布局/图片高度变化，不是用户换页；
     * 先用同一消息锚点恢复，不能把浏览器自动锚定误记成新的用户位置。 */
    __chatAnchorRestore(log, state.anchor);
    state.top = log.scrollTop;
  }) : null;
  state.ro = ro;
  state.generation = __chatAnchorGen;
  state.log = log; state.onScroll = onScroll; state.observe = observe;
  log.addEventListener("scroll", onScroll, {passive:true});
  observe();
  __chatAnchorCtl = state;
}
/* RP_PCOMMENTS 段评 marker 挂载：只处理带 m.pcomments 的消息；没有评论数据或
 * 模块/配置关闭时不会调用 decorate，DOM 零变化。marker 全部由 RP_PCOMMENTS_UI
 * 用 createElement/textContent 插入，不经过 innerHTML。 */
function renderPcommentsDecorations(){
try{
  if(typeof RP_PCOMMENTS_UI === "undefined" || !RP_PCOMMENTS_UI || typeof RP_PCOMMENTS_UI.decorate !== "function") return;
  if(typeof document === "undefined" || !document) return;
  const log = document.getElementById("chatlog");
  if(!log) return;
  let h = null;
  try{ if(typeof getHistSafe === "function" && typeof chatHistKey === "function") h = getHistSafe(chatHistKey()); }catch(e){ h = null; }
  if(!h || !h.length) return;
  let els = [];
  try{ els = log.querySelectorAll("[data-pc-idx]"); }catch(e){ els = []; }
  for(let i = 0; i < els.length; i++){
    const el = els[i];
    if(!el) continue;
    let idx = -1;
    try{ idx = parseInt(el.getAttribute("data-pc-idx"), 10); }catch(e){ idx = -1; }
    if(!(idx >= 0) || !h[idx]) continue;
    const m = h[idx];
    if(!m.pcomments || !Array.isArray(m.pcomments.items) || !m.pcomments.items.length) continue;
    RP_PCOMMENTS_UI.decorate(el, m);
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function renderChat(forceBottom, opts){
opts = opts || {};
const _noAnimRender = !!opts.noAnim || !opts.realtime;
const _k = chatHistKey();
/* 打字机准入：这个聊天在本会话是否已经被渲染过（即用户正看着它时新消息才配逐字播）。
 * 首次渲染（刚打开这个聊天）一律全文直出——进门重播就是用户实报的「打开就狂闪」。 */
const _chatWasOpen = !!__twSeenChats[_k + "|touched"];
__twSeenChats[_k + "|touched"] = 1;
const h = getHistSafe(_k);
/* 记录重建前的滚动位置：非贴底场景（后台补选项/用户上滑读历史）重建 DOM 后必须还原，
 * 否则 innerHTML 清空会把 scrollTop 归零，从此 chatNearBottom() 永远为 false → 每条都“回顶”。 */
const log = $("#chatlog");
if(!log) return;
/* onUserMsg 已显式传 true：在等待首 token 前建立主动发送窗口，普通后台刷新不续期。 */
if(forceBottom && typeof STREAMING !== "undefined" && STREAMING){
  window.__forceBottomUntil = Math.max(window.__forceBottomUntil || 0, Date.now() + 30000);
}
let __prevScrollTop = 0, __prevScrollH = 0;
try{ __prevScrollTop = log.scrollTop; __prevScrollH = log.scrollHeight; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
const __stDepthFlag = __chatStDepthDependent();
const __envSig = __chatRenderEnvSig(_k);
const __msgBaseSigs = h.map((m, i)=>__chatMsgBaseSig(m, i));
const _sig = chatRenderSig(_k, h, __envSig, __msgBaseSigs);
/* 切角色/重进聊天会重建 #chatlog（DOM 为空但签名仍是旧的），此时必须强制重绘 */
const _domFresh = !log.firstChild;
/* P1-r：新进聊天/重建日志时恢复完整输入栏与进场宽限，避免 CG 图迟到/自动吸底把底栏藏成细条 */
if(_domFresh && typeof window.__chatEnterResetBars === "function"){
  try{ window.__chatEnterResetBars(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
const __forceWin = !!(typeof window !== "undefined" && !window.__optionUserScrolled && ((window.__forceBottomUntil && Date.now() < window.__forceBottomUntil) || (window.__optionPinUntil && Date.now() < window.__optionPinUntil)));
if(_sig === __chatRenderSig && !(_domFresh && h.length) && !opts.force){
  /* 数据未变：跳过整页重建（重复调用收敛为一次），仅按需保持滚动位置 */
  if(forceBottom || __forceWin){ try{ markProgScroll(); }catch(e){ console.warn('[fusheng]', e && e.message || e); } try{ log.scrollTop = log.scrollHeight; }catch(e){ console.warn('[fusheng]', e && e.message || e); } }
  __chatScrollDiag("unchanged", log, {stick:!!forceBottom || __forceWin, forceWindow:__forceWin});
  return;
}
twStop(); /* 真重建才取消旧帧；签名相同的重复刷新保留正在揭示的全文进度。 */
__chatRenderSig = _sig;
const __batchGen = ++__chatBatchGen;
/* 用户上滑看历史时不强制回底(防抖动); 发出新消息等场景由调用方传 true。
 * 进聊天首屏（刚重建空 #chatlog）由入口显式传 true，免掉 chatNearBottom 读
 * scrollHeight 触发同步布局（手机档 x6 实测 ~64ms）。 */
const stick = !!forceBottom || __forceWin || chatNearBottom();
__chatScrollDiag("render", log, {stick:!!stick, forced:!!forceBottom, forceWindow:__forceWin});
const __anchorBefore = stick ? null : __chatAnchorRead(log);
const __topBefore = log.scrollTop;
__chatAnchorStop();
renderChatSearch();
if(SEARCH.active && SEARCH.q.trim()){ // 新消息进来时重算命中
searchHits();
/* 零命中后的 -1 也要归一化；后台更新只选中，不主动跳转滚动。 */
SEARCH.cur = SEARCH.hits.length ? Math.max(0, Math.min(SEARCH.cur, SEARCH.hits.length-1)) : -1;
updateSearchBar();
}
let lastAI = -1;
h.forEach((m, i)=>{
if(m.role==="assistant" && String(m.content || "").indexOf("⚠️")!==0
&& String(m.content || "").indexOf("【OOC")!==0 && String(m.content || "").indexOf("（已停止")!==0) lastAI = i;
});
/* v37: 命中集合每次渲染只建一次，避免每条消息 indexOf 线性查找 */
const __hitSet = SEARCH.active ? new Set(SEARCH.hits) : null;
/* 美化壬: 日期分隔预计算 —— 首条、或与上一条跨天时, 在该条前插分隔 */
const __sepSet = new Set();
{
  let lastDay = "";
  h.forEach((m, i)=>{
    if(!m.ts) return;
    const d = new Date(m.ts);
    if(isNaN(d.getTime())) return; /* 坏时间戳不插日期分隔（也不污染 lastDay） */
    const dk = d.getFullYear() + "-" + d.getMonth() + "-" + d.getDate();
    if(dk !== lastDay){ __sepSet.add(i); lastDay = dk; }
  });
}
const motionSeen = __motionSeenMessages.get(_k) || new Set();
/* P1-6：仅实时插入（聊天已打开、DOM 非新建、非历史/恢复/搜索定位的 noAnim 渲染）
 * 的未见消息参与入场；同批最多 3 条，其余一律 msg-noanim（无 stagger）。 */
const newMids = new Set();
/* 流式外壳已经入场，完成态只替换正文，不再重播位移。 */
if(opts.streamedMid) motionSeen.add(opts.streamedMid);
if(!_noAnimRender && _chatWasOpen && !_domFresh){
  let __animCount = 0;
  h.forEach((m, i)=>{
    const id = m.mid || m.id || String(i)+"|"+(m.ts||"");
    if(!motionSeen.has(id) && __animCount < 3){ newMids.add(id); __animCount++; }
  });
}
h.forEach((m, i)=>{ motionSeen.add(m.mid || m.id || String(i)+"|"+(m.ts||"")); });
__motionSeenMessages.set(_k, motionSeen);
/* PF-5b2: 归档入口按钮（有归档才显示；纯静态 HTML + 整数条数，无注入面）。
 * 按钮只开只读面板，归档消息不拼进 h —— 保住 delMsg/搜索对 h 下标的依赖。 */
let __arcBtn = "";
try{ if(typeof RP_CHATARC !== "undefined" && RP_CHATARC) __arcBtn = RP_CHATARC.buttonHTML(_k) || ""; }
catch(e){ console.warn('[fusheng]', e && e.message || e); }
const __renderOneUncached = (m, idx)=>{
const __midKey = m.mid || m.id || String(idx)+"|"+(m.ts||"");
const __msgCls = (newMids.has(__midKey) && !(m.mid && m.mid === __twSettledMid)) ? " msg-new" : " msg-noanim";
const __sep = __sepSet.has(idx) ? `<div class="daysep">${esc(daySepText(m.ts))}</div>` : "";
/* 推剧情触发注记：居中显示，不占气泡 */
if(m.pushNote){
  return __sep + `<div class="pushnote">${icon("clapperboard",14)} 剧情推进</div>`;
}
/* 幕转场分隔卡：第 N 幕 + 前情提要，居中呈现，不占气泡 */
if(m.stageDiv){
  const d = m.stageDiv;
  return __sep + `<div class="stagediv"><div class="stagediv-no">第 ${d.stageNo} 幕</div>`
    + `<div class="stagediv-title">《${esc(d.stageTitle)}》</div>`
    + (d.prevRecap ? `<div class="stagediv-recap">前情 · 上一幕《${esc(d.prevTitle)}》：${esc(d.prevRecap)}</div>` : "")
    + `</div>`;
}
/* 幕末结算卡：关键事件 / 玩家选择 / 下一幕预告 */
if(m.ending){
return `<div class="msg sysmsg"><div class="msgcol">${endingHTML(m.ending)}</div></div>`;
}
if(m.stageEnd){
  return __sep + stageEndHTML(m.stageEnd);
}
/* 命运骰卡（一期）：系统掷骰结果，居中呈现 */
if(m.fate){
  return __sep + fateHTML(m.fate);
}
if(m.digest){
  return __sep + digestHTML(m.digest);
}
/* 发送失败的 ghost 消息：系统身份呈现（kimi 审计 I2）。居中警示条，不带头像/名牌、
 * 不走分排、不显示时间；群聊里即使带 speaker 也不显示。文案按 m.content 原文 esc。
 * 保留 id/data-mid 供搜索跳转与按 mid 定位使用。 */
if(m.ghost){
  const __gHit = !!__hitSet && __hitSet.has(idx);
  const __gCur = __gHit && SEARCH.hits[SEARCH.cur]===idx;
  /* P1-6：失败提示按实时消息入场（新 ghost 有轻微落点，历史/恢复渲染 noanim）。 */
  const __gCls = (newMids.has(__midKey) ? " msg-new" : " msg-noanim") + (__gCur ? " curhit" : "");
  return __sep + `<div class="ghostnote${__gCls}" id="smsg-${idx}" data-mid="${esc(m.mid||m.id||"")}" role="alert"`
    + ` style="display:flex;flex-direction:column;align-items:center;gap:6px;margin:10px auto;max-width:86%;padding:8px 14px;`
    + `border:1px dashed rgba(200,80,60,.55);border-radius:10px;background:rgba(200,80,60,.08);text-align:center">`
    + `<div class="ghostnote-text" style="font-size:calc(13px * var(--fs));color:var(--danger, #c8503c);white-space:pre-wrap;word-break:break-word">${esc(m.content)}</div>`
    + `<div class="ghostbar">`
    +   `<button onclick="event.stopPropagation();retryGhost(${jq(idx)})">↻ 重试</button>`
    +   `<button onclick="event.stopPropagation();delMsgAsk(${jq(idx)})">删除</button>`
    + `</div>`
    + `</div>`;
}
const mtype = m.mtype || (m.role==="user" ? "player" : "char");
const who = m.role==="user"
? (mtype==="narr" ? icon("scroll")+" 旁白" : (mtype==="npc" ? (m.speaker||"我") : travPlayerName()))
: (CHAT.mode==="group"?(m.speaker||"?"):(CHAT.mode==="traverse"?"世界":CHAT.name));
const showWho = CHAT.mode==="group" || m.role==="assistant"; /* S6→v42: 群聊保留说话人姓名行；v42 起 AI 消息一律带头像+名牌（「人」在场） */
let whoHTML = m.role==="assistant" ? chatWhoHTML(who) : `<div class="who">${esc(who)}</div>`;
/* NPC 主动消息标记：ambientOnOpen 写入历史时打了 proactive 字段，渲染层此前
 * 没人读它，用户分不清哪条是角色主动发的。名字行内挂一个克制的小标签，
 * 用行内样式不新增 CSS；历史里的旧主动消息带同一字段，同样显示。 */
if(m.proactive && m.role==="assistant"){
const proTag = `<span class="protag" title="这条是 TA 主动发来的" style="font-size:calc(10px * var(--fs));color:var(--gold-soft);border:1px solid var(--gold-soft);border-radius:8px;padding:0 5px;line-height:1.5;letter-spacing:.08em">主动</span>`;
whoHTML = whoHTML.replace(/<\/div>\s*$/, proTag + "</div>");
}
/* P0 流式中断自动续写：网络断开后保留半截并用非流式补完，名牌挂个克制小标 */
if(m.autoRetry && m.role==="assistant"){
const retryTag = `<span class="retrytag" title="网络中断，已自动从断点续写" style="font-size:calc(10px * var(--fs));color:var(--muted,#8a8f98);border:1px solid var(--line,#3a3f47);border-radius:8px;padding:0 5px;line-height:1.5;letter-spacing:.08em">续写</span>`;
whoHTML = whoHTML.replace(/<\/div>\s*$/, retryTag + "</div>");
}
let extra = "";
const rateBtns = m.role==="assistant"
? `<button class="${m.rating===1?"on":""}" onclick="event.stopPropagation();rateMsg(${jq(idx)},1)" aria-label="赞" aria-pressed="${m.rating===1?"true":"false"}">${icon("thumb-up",16)}</button>`
+ `<button class="${m.rating===-1?"on":""}" onclick="event.stopPropagation();rateMsg(${jq(idx)},-1)" aria-label="踩" aria-pressed="${m.rating===-1?"true":"false"}">${icon("thumb-down",16)}</button>` : "";
/* S-4 召回指示器：本条 AI 回复注入了记忆/世界书时，气泡工具条出现 🧠 角标 */
const memBtn = (m.role==="assistant" && ((m.memHits&&m.memHits.length)||(m.loreHits&&m.loreHits.length)))
? `<button onclick="event.stopPropagation();toggleMemHits(${jq(idx)})" title="这次想起了什么" aria-label="这次想起了什么">${icon("brain",16)}</button>` : "";
/* 🧠 命中透明度：第一次出现时解释一次含义 */
if(memBtn){ try{
  if(!localStorage.getItem("nd_memhit_tip")){
    localStorage.setItem("nd_memhit_tip", "1");
    setTimeout(()=>{ const _tip = ()=>{ rpToast("🧠 表示这条回复参考了记忆 / 世界书，点它查看明细"); };
      try{ (typeof window.rpTip==="function") ? window.rpTip(_tip, 2600) : _tip(); }catch(e){ console.warn('[fusheng]', e && e.message || e); } }, 1200);
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); } }
if(m.role==="assistant" && idx===lastAI){
if(m.candidates && m.candidates.length>1){
extra += `<div class="swipe" onclick="event.stopPropagation()"><button onclick="swipeMsg(${jq(idx)},-1)">‹</button>`
+ `<span>${(m.ci||0)+1}/${m.candidates.length}</span>`
+ `<button onclick="swipeMsg(${jq(idx)},1)">›</button>`
+ `<button onclick="event.stopPropagation();delCandidateMsg(${jq(idx)})" title="删除当前这个版本" aria-label="删除当前版本">✕</button></div>`;
}
/* P0: 穿越模式的 regenMsg 是坏的（CHAT.runId 为空），改走 regenMsgAt */
const regenBtn = CHAT.mode==="traverse"
? `<button onclick="event.stopPropagation();regenMsgAt(${jq(idx)})">↻ 重生</button>`
: `<button onclick="event.stopPropagation();regenMsg()">↻ 重生</button>`;
extra += `<div class="msgtools">` + rateBtns + memBtn
+ voiceBubbleHTML(idx, m)
+ (repickInfo() ? `<button onclick="event.stopPropagation();repickOption()" title="回到上一个决策点重新选择">↩ 重选</button>` : "")
+ `<button onclick="event.stopPropagation();editMsg(${jq(idx)})">编辑</button>`
+ `<button onclick="event.stopPropagation();copyMsg(${jq(idx)})">复制</button>`
+ regenBtn
+ `<button onclick="event.stopPropagation();delMsgAsk(${jq(idx)})">删除</button></div>`;
} else {
extra = `<div class="msgtools">` + rateBtns + memBtn
+ (m.role==="assistant"?voiceBubbleHTML(idx,m):"")
+ (m.role==="assistant" ? `<button onclick="event.stopPropagation();regenMsgAt(${jq(idx)})" title="重生这条（会删掉它后面的消息）">↻ 重生</button>` : "")
+ `<button onclick="event.stopPropagation();editMsg(${jq(idx)})">编辑</button>`
+ `<button onclick="event.stopPropagation();copyMsg(${jq(idx)})">复制</button>`
+ `<button onclick="event.stopPropagation();delMsgAsk(${jq(idx)})">删除</button></div>`;
}
const _st = stripAssistantBody(m, idx, idx===lastAI);
let body = _st.body;
/* 酒馆卡消息里的 {{user}}/{{char}} 在显示层也替换：显示当前旅人身份/人设名，不再把字面宏留给用户 */
try{ if(typeof applyDisplayMacros === "function") body = applyDisplayMacros(body); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
let __vbBlocks = [];
try{ const __vb = varBlockPrepare(body, m.role); body = __vb.text; __vbBlocks = __vb.blocks || []; }
catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* 对话分区（RP_ZONES）：助手消息里的 [推演]/[思考] 从正文剥离为折叠块。 */
let __zonesHTML = "";
try{
  if(m.role==="assistant" && typeof RP_ZONES!=="undefined" && RP_ZONES && typeof RP_ZONES.applyDisplay==="function"){
    const __z = RP_ZONES.applyDisplay(body);
    if(__z && __z.zones && __z.zones.length){ body = __z.text; __zonesHTML = __z.html || ""; }
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* 2026-12-16 ST 正则兼容(显示路径): 预设 markdownOnly 脚本 + 当前聊天绑定角色卡的局部正则;
 * 命中块以 @@STREGn@@ 占位, md 后回填 HTML。切卡/离开聊天由 RP_CARD_REGEX 实时解析, 不缓存。 */
let __stDisp = null;
try{
  if(typeof RP_ST_REGEX !== "undefined"){
    const __stP = (typeof resolveStPreset === "function") ? resolveStPreset() : null;
    let __stScripts = (__stP && __stP.regexScripts)
      ? ((typeof RP_PRESET !== "undefined" && RP_PRESET.effectiveRegexScripts)
          ? RP_PRESET.effectiveRegexScripts(__stP) : __stP.regexScripts.slice())
      : [];
    __stScripts = __stScripts.filter(r => r && !r.disabled);
    if(typeof RP_CARD_REGEX !== "undefined" && RP_CARD_REGEX.currentScripts){
      const __cardScripts = RP_CARD_REGEX.currentScripts();
      if(__cardScripts && __cardScripts.length) __stScripts = __stScripts.concat(__cardScripts);
    }
    __stScripts = __stScripts.filter(r => r && !r.disabled);
    /* 星标: 即使没有预设/角色卡正则也要走 applyDisplay —— 它负责剥掉
       <content>/<摘要>/<小剧> 这类包裹标签、残留 HTML 标签和状态栏兜底；
       以前只在 __stScripts.length 时调用，无脚本的新导入卡会把 <content> 裸奔。 */
    if(typeof RP_ST_REGEX.applyDisplay === "function")
      __stDisp = RP_ST_REGEX.applyDisplay(body, m.role, __stScripts, {depth: h.length - 1 - idx});
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
let __stText = __stDisp ? __stDisp.text : body;
let __tavernSkinBlocks = [];
try{
  if(typeof RP_TAVERN_SKIN !== "undefined" && RP_TAVERN_SKIN && typeof RP_TAVERN_SKIN.prepare === "function"){
    const __ts = RP_TAVERN_SKIN.prepare(__stText, (typeof displayMacroNames==="function") ? displayMacroNames() : null);
    if(__ts && __ts.blocks && __ts.blocks.length){ __stText = __ts.text; __tavernSkinBlocks = __ts.blocks; }
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
const __stBlocks = __stDisp ? __stDisp.blocks : null;
const cardHTML = _st.cardHTML;
const isHit = !!__hitSet && __hitSet.has(idx);
const isCur = isHit && SEARCH.hits[SEARCH.cur]===idx;
const oocTag = _st.oocTag;
const sceneCard = _st.sceneCard;
/* 兼容旧渲染契约：sceneCardHTML(sceneCard, {idx: idx}) */
const sceneHTML = (sceneCard && typeof sceneCardHTML === "function") ? sceneCardHTML(sceneCard, {idx: idx, message: m, history: h}) : "";
/* CG 定格图（2026-11-24）：自动落图挂在消息上（m.cgImg），贴在场景卡之后。 */
const cgBindingCurrent = !m.cgBinding || m.cgBinding.status !== "valid" || !m.cgBinding.boundRevisionId
  || typeof RP_SCENEIMG === "undefined" || !RP_SCENEIMG.revisionIdOf
  || String(m.cgBinding.boundRevisionId) === String(RP_SCENEIMG.revisionIdOf(m));
const cgRaw = (m.role==="assistant" && typeof m.cgImg === "string") ? m.cgImg : "";
let cgResolved = cgRaw;
try{ if(cgRaw && typeof RP_IMGSTORE !== "undefined" && RP_IMGSTORE && typeof RP_IMGSTORE.resolve === "function") cgResolved = RP_IMGSTORE.resolve(cgRaw); }catch(e){ cgResolved = cgRaw; }
const cgSafe = (m.role==="assistant" && cgBindingCurrent && m.cgImgStatus !== "invalid" && cgResolved && /^(data:image\/|https:\/\/)/i.test(cgResolved)) ? cgResolved : "";
const cgHTML = cgSafe ? `<div class="cgtpl polaroid${(typeof isFreshImg === "function" && isFreshImg(cgSafe)) ? " developing" : ""}"><img class="sct-img" src="${escH(cgSafe)}" alt="" onclick="event.stopPropagation();viewImgFull(this.src)"><div class="cgt-k">定格${m.cgId ? " · " + esc(m.cgId) : ""}</div></div>` : "";
/* v42: AI 消息按旁白/对白分排（见 js/app_ui.js chatSegHTML） */
const segOn = chatSegEligible({role: m.role, content: body}) && !(__stBlocks && __stBlocks.length) && !__vbBlocks.length;
const _mdh0 = hlRestore(md(hlSearchRaw(__stText)));
/* 酒馆卡 ST 正则替换块也可能塞入整段 HTML（状态栏/选项/主页）；注入前同样降级为折叠预览。 */
let __stBlocksSafe = __stBlocks;
try{
  if(__stBlocks && __stBlocks.length && typeof RP_TAVERN_SKIN !== "undefined" && RP_TAVERN_SKIN && typeof RP_TAVERN_SKIN.prepare === "function"){
    __stBlocksSafe = __stBlocks.map(function(b){
      const __r = RP_TAVERN_SKIN.prepare(String(b == null ? "" : b), (typeof displayMacroNames==="function") ? displayMacroNames() : null);
      if(__r && __r.blocks && __r.blocks.length){ for(let __i=0;__i<__r.blocks.length;__i++) __tavernSkinBlocks.push(__r.blocks[__i]); return __r.text; }
      return b;
    });
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
const _mdh = ((__stBlocksSafe && __stBlocksSafe.length) ? _mdh0.replace(/@@STREG(\d+)@@/g, (_, n)=>__stBlocksSafe[+n] || "") : _mdh0)
  .replace(/@@RP_VB(\d+)@@/g, (_, n)=>__vbBlocks[+n] || "")
  .replace(/@@TAVERNSKIN(\d+)@@/g, (_, n)=>__tavernSkinBlocks[+n] || "");
/* v6：带同修摘要的主动消息在正文末尾挂可点入口（闪卡 / 续课）；字段只由 heartbeat 写入。 */
const studyEntryHTML = (typeof studyMsgEntryHTML === "function") ? studyMsgEntryHTML(m.studyEntry) : "";
const rendered = (oocTag ? `<div class="ooc-tag">${esc(oocTag.tag)}</div>` : "") + (segOn ? chatSegHTML(_mdh) : _mdh) + __zonesHTML + cardHTML + studyEntryHTML;
/* M4: 长文本折叠（Talkie FoldTextView，阈值 600 字） */
/* 长文本折叠 + 多轮折叠：历史轮次的助手消息（>280 字或带选项卡）默认收起，最新一轮仍按 600 字阈值展开。 */
const needFold = _st.body.length > 600 || (m.role === "assistant" && idx !== lastAI && (_st.body.length > 180 || !!_st.cardHTML));
const foldOpen = needFold && (m.foldOpen === true || (window.__searchUnfold && window.__searchUnfold.has(String(m.mid || m.id || idx))));
const bubbleInner = needFold
? `<div class="foldbody">${rendered}</div><button class="foldtoggle" onclick="event.stopPropagation();foldToggle(this,${jq(idx)})">${foldOpen ? "收起" : "展开全文"}</button>`
: rendered;
/* Soul 冲突徽章 */
const conflictBadge = (m._conflicts && m._conflicts.length && !m._conflictResolved && typeof RP_SOUL_CFG !== "undefined")
? RP_SOUL_CFG.conflictBadgeHTML(m._conflicts, idx) : "";
/* Tier1 接线结算条：好感变化 / CG / 判定等结构化结果挂在气泡下方 */
const wireHTML = (m.role==="assistant" && m.wire && typeof RP_WIRING!=="undefined" && RP_WIRING.wireHTML) ? RP_WIRING.wireHTML(m.wire) : "";
return __sep + `<div class="msg${__msgCls} ${m.role==="user"?"me":""}${mtype==="narr"?" narr":""}${mtype==="npc"?" npc":""}${isCur?" curhit":""}" id="smsg-${idx}" data-mid="${esc(m.mid||m.id||"")}" data-pc-idx="${jq(idx)}" onclick="toggleTools(event,${jq(idx)})" oncontextmenu="event.preventDefault();msgMenu(${jq(idx)});return false;" ontouchstart="msgPressStart(event,${jq(idx)})" ontouchend="msgPressEnd()" ontouchmove="msgPressEnd()">`
+ `<div class="msgcol">${showWho?whoHTML:""}<div class="bubble${segOn?" segd":""}${needFold?(" foldable"+(foldOpen?"":" collapsed")):""}">${bubbleInner}${conflictBadge}</div>${sceneHTML}${cgHTML}${wireHTML}${extra}</div>`
+ `</div>`;
};
const __renderOne = (m, idx)=>{
m = m || {};
const __midKey = m.mid || m.id || String(idx)+"|"+(m.ts||"");
const __msgCls = (newMids.has(__midKey) && !(m.mid && m.mid === __twSettledMid)) ? " msg-new" : " msg-noanim";
const __isLastNow = idx === lastAI;
const __sepNow = __sepSet.has(idx);
const __hitNow = !!__hitSet && __hitSet.has(idx);
const __curNow = __hitNow && SEARCH.hits[SEARCH.cur]===idx;
let __unfoldNow = false;
try{ __unfoldNow = !!(window.__searchUnfold && typeof window.__searchUnfold.has === "function" && window.__searchUnfold.has(String(m.mid || m.id || idx))); }catch(e){ __unfoldNow = false; }
let __ck = "";
try{
  __ck = __msgBaseSigs[idx] + "#" + __envSig + "|i=" + idx + "|c=" + __msgCls
    + "|l=" + (__isLastNow?1:0) + "|s=" + (__sepNow?1:0) + "|h=" + (__hitNow?1:0)
    + "|u=" + (__curNow?1:0) + "|f=" + ((m.foldOpen === true || __unfoldNow) ? 1 : 0)
    + (__stDepthFlag ? "|d=" + (h.length - 1 - idx) : "");
}catch(e){ __ck = ""; console.warn('[fusheng]', e && e.message || e); }
if(__ck){
  const __cached = __chatCacheGet(__ck);
  if(__cached !== undefined) return __cached;
}
const __html = __renderOneUncached(m, idx);
__chatCacheSet(__ck, __html);
return __html;
};
/* 转场分批上屏（手机档 x6 实测 80 条消息同步构建+布局 ~600ms）：首帧只同步
 * 渲染最近 30 条，其余历史按 30 条一批走空闲帧 prepend；插旧消息时若原本贴底
 * 则保持贴底，若在看历史则按新增高度补偿 scrollTop，避免视口跳动。 */
const __buildRange = (from, to)=>{ let out = ""; for(let i=from;i<to;i++) out += __renderOne(h[i], i); return out; };
/* 转场性能：首屏只同步渲染最近 12 条（已够铺满 360x800 一屏），其余历史按 30 条
 * 一批在滚动/流式静止后走空闲帧 prepend，避免回填抢占交互帧。 */
const __INITIAL_MSGS = 12, __BATCH_MSGS = 30;
/* 搜索定位时一次渲染全部：否则命中的早期消息不在首屏 12 条内, scrollToHit 找不到节点,
 * 异步回填也不会滚动到命中位置。 */
const __firstFrom = (opts.all || (SEARCH.active && SEARCH.q.trim()) || __anchorBefore) ? 0 : Math.max(0, h.length - __INITIAL_MSGS);
if(log.classList && log.classList.add){
  if(__anchorBefore) log.classList.add("noanchor", "anchor-layout");
  /* 没有可恢复锚点时只能保原 scrollTop，也必须禁用估算高度的二次收敛。 */
  log.classList.toggle("follow-layout", !!stick || !__anchorBefore);
}
const __initialHTML = (__arcBtn + __buildRange(__firstFrom, h.length))
|| `<div class="empty"><span class="empty-seal" aria-hidden="true">浮生</span>还没有对话，打个招呼吧<br><span style="font-size:calc(12px * var(--fs))">试试：你是谁？</span></div>`;
if(!__chatDomCommit(log, __initialHTML, false)) log.innerHTML = __initialHTML;
if(!stick){
  const __anchorCls = log.classList;
  if(__anchorCls && __anchorCls.add) __anchorCls.add("noanchor");
  const __restoreBefore = ()=>{
    const restored = __chatAnchorRestore(log, __anchorBefore);
    if(!restored && Number.isFinite(__topBefore)) log.scrollTop = __topBefore;
    __chatScrollDiag("anchor", log, {restored:restored, fallback:!restored});
  };
  __restoreBefore();
  const __anchorRelease = ()=>{
    __restoreBefore();
    __chatAnchorStart(log, __anchorBefore || __chatAnchorRead(log));
    if(__anchorCls && __anchorCls.remove) __anchorCls.remove("noanchor", "anchor-layout");
    if(__chatAnchorCtl) { __chatAnchorCtl.top = log.scrollTop; __chatAnchorCtl.locked = false; __chatAnchorCtl.observe(); }
  };
  __chatAnchorTimer = setTimeout(()=>{ __chatAnchorTimer = 0; __anchorRelease(); }, 50);
}
/* 剧本包预生成开场白旁边给“换一个开场白”按钮；只有还没发过用户消息时才显示。 */
try{
  if(typeof CHAT !== "undefined" && CHAT.mode === "traverse" && !h.some(m => m.role === "user")){
    var __oi = -1; for(var __k = 0; __k < h.length; __k++){ if(h[__k] && h[__k].role === "assistant"){ __oi = __k; break; } }
    if(__oi >= 0 && __oi <= 1){
      var __om = document.getElementById("smsg-" + __oi), __ob = __om && __om.querySelector(".bubble");
      if(__ob && !__om.querySelector("#travRegenBtn")) __ob.insertAdjacentHTML("afterend", '<div style="margin-top:8px"><button id="travRegenBtn" class="btn" style="font-size:12px;padding:5px 12px" onclick="regenTravOpening()">换一个开场白</button></div>');
    }
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(__firstFrom > 0){
  const __logRef = log;
  let __lastHistoryMove = Date.now(), __historyTimer = 0;
  const __historyBusy = ()=>{ __lastHistoryMove = Date.now(); };
  log.addEventListener("scroll", __historyBusy, {passive:true});
  const __historyCleanup = ()=>{
    clearTimeout(__historyTimer);
    log.removeEventListener("scroll", __historyBusy);
  };
  const __queueBatch = (fn)=>{
    /* 历史回填让出滚动与流式：小批次 + 300ms 静止窗口，不再在手指滑动时
     * 每 30 条强制量高/补偿。保持全部消息与原始下标，不改变搜索/删除语义。 */
    __historyTimer = setTimeout(()=>{
      if(__batchGen !== __chatBatchGen || __logRef.isConnected === false){ __historyCleanup(); return; }
      if(Date.now() - __lastHistoryMove < 300 || (typeof STREAMING !== "undefined" && STREAMING)){
        __queueBatch(fn); return;
      }
      if(typeof requestIdleCallback === "function") requestIdleCallback(fn, {timeout: 500});
      else fn();
    }, 300);
  };
  const __fillOlder = (end)=>{
    if(__batchGen !== __chatBatchGen){ __historyCleanup(); return; }
    const l = document.getElementById("chatlog");
    if(!l || l !== __logRef || l.isConnected === false){ __historyCleanup(); return; }
    if(Date.now() - __lastHistoryMove < 300 || (typeof STREAMING !== "undefined" && STREAMING)){
      __queueBatch(()=>__fillOlder(end)); return;
    }
    const from = Math.max(0, end - __BATCH_MSGS);
    const html = __buildRange(from, end);
    if(!html) return;
    let prevH = 0, prevTop = 0, prevClient = 0, near = false;
    try{ prevH = l.scrollHeight; prevTop = l.scrollTop; prevClient = l.clientHeight; near = (prevH - prevTop - prevClient) < 160; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    let __inserted = false;
    try{ if(typeof __chatDomCommit === "function") __inserted = __chatDomCommit(l, html, true); }catch(e){ __inserted = false; }
    if(!__inserted){
      try{ l.insertAdjacentHTML("afterbegin", html); }catch(e){ l.innerHTML = html + l.innerHTML; }
    }
    try{ if(typeof __chatAnchorCtl !== "undefined" && __chatAnchorCtl && __chatAnchorCtl.log === l) __chatAnchorCtl.observe(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    try{ renderPcommentsDecorations(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    try{
      const delta = l.scrollHeight - prevH;
      markProgScroll();
      const forceBottom = (typeof window !== "undefined" && !window.__optionUserScrolled && (Date.now() < window.__forceBottomUntil || Date.now() < window.__optionPinUntil));
      if(near || forceBottom){ try{ if(typeof streamFollowMarkProgrammatic === "function") streamFollowMarkProgrammatic(l); }catch(e){} l.scrollTop = l.scrollHeight; }
      else if(delta > 0) l.scrollTop = prevTop + delta;
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    if(from > 0) __queueBatch(()=>__fillOlder(from));
    else __historyCleanup();
  };
  __queueBatch(()=>__fillOlder(__firstFrom));
}
renderCtxBar();
/* 输入行常驻「↻ 重生」跟着最后一条消息走（2026-12-08）：删/改消息后 renderChat 不会重建
 * .chatbar（重建会吞输入草稿），只同步那个钮的可用态。 */
try{ if(typeof refreshRegenEntry === "function") refreshRegenEntry(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
try{ if(CHAT.mode==="group") paintChatPortrait(); }catch(e){ console.warn('[fusheng]', e && e.message || e); } /* v42: 群聊立绘跟随最近发言者 */
if(stick){
  markProgScroll();
  try{ if(typeof streamFollowMarkProgrammatic === "function") streamFollowMarkProgrammatic(log); }catch(e){}
  if(opts && opts.deferScroll && typeof requestAnimationFrame === "function"){
    /* 进聊首屏：同步读 scrollHeight 会强制布局刚插入的消息（手机档 x6 实测
     * 30 条 ~300ms），推迟到首帧 rAF 内滚到底，首帧绘制前落定不影响观感。 */
    requestAnimationFrame(()=>{
      try{
        if(!log || log.isConnected === false) return;
        markProgScroll();
        try{ if(typeof streamFollowMarkProgrammatic === "function") streamFollowMarkProgrammatic(log); }catch(e){}
        log.scrollTop = log.scrollHeight;
      }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    });
  }else{
    log.scrollTop = log.scrollHeight;
  }
  /* 选项回合：rAF/短延时再钉一次，抵消 content-visibility / 图片异步解码后的高度修正把顶部带出视口。 */
  try{
    if(window.__optionPinUntil && Date.now() < window.__optionPinUntil && !window.__optionUserScrolled){
      const __pinU = window.__optionPinUntil;
      const __repin = ()=>{ try{
        if(Date.now() >= __pinU || window.__optionUserScrolled) return;
        const l2 = document.getElementById("chatlog");
        if(!l2 || l2.isConnected === false) return;
        markProgScroll();
        try{ if(typeof streamFollowMarkProgrammatic === "function") streamFollowMarkProgrammatic(l2); }catch(e){}
        l2.scrollTop = l2.scrollHeight;
      }catch(e){} };
      if(typeof requestAnimationFrame === "function") requestAnimationFrame(__repin);
      setTimeout(__repin, 120);
      setTimeout(__repin, 420);
    }
  }catch(e){}
}
renderWsBar();
renderSimBar();
try{ if(typeof renderVarStatusBar === "function") renderVarStatusBar(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
try{ refreshSceneBanner(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
animateWireNum(log);
/* 段评 marker：仅当消息带 m.pcomments 且配置开启时，由 RP_PCOMMENTS_UI.decorate 在
 * 气泡内按原文锚点插入小标记；关闭/无数据时 decorate 不遍历、DOM 零变化。 */
try{ renderPcommentsDecorations(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* P2 打字机：只对"本会话内新到达的最新一条 AI 消息"做逐字动画；
 * 打开已有聊天时现存消息一律先登记为已见、直接全文呈现（修冷启动重播狂闪） */
try{
if(lastAI>=0){
const key = chatHistKey()+"|"+h.length+"|"+(h[lastAI].ts||h[lastAI].content.length);
const hk = chatHistKey();
const tok = h[lastAI].mid || h[lastAI].id || key;
const seen = __twSeenChats[hk] || (__twSeenChats[hk] = new Set());
if(!_chatWasOpen){
seen.add(tok); /* 刚打开这个聊天：现存末条只登记不重播，全文直出 */
TW.key = key;
}else if(lastAI===h.length-1 && !seen.has(tok) && TW.key!==key && typeof RP_TYPEWRITER!=="undefined" && RP_TYPEWRITER.shouldAnimate()){
seen.add(tok);
TW.key = key;
const m = h[lastAI];
/* 与常规渲染同一剥离：<scene>/<diary>、OOC、Suot 协议原文不会在打字期间裸露 */
const st0 = stripAssistantBody(m, lastAI, true);
try{ if(varBlockFoldOn() && typeof RP_VARBLOCK !== "undefined" && RP_VARBLOCK && RP_VARBLOCK.stripBlocks) st0.body = RP_VARBLOCK.stripBlocks(st0.body); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
twStart(lastAI, st0.body, st0.cardHTML, h[lastAI].mid || h[lastAI].id || "");
}else{
seen.add(tok);
TW.key = key;
}
}
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* v42-10: 流式中且还没有 live 气泡 → 末尾补上等待态（innerHTML 重建会冲掉它） */
try{ showPenWait(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(stick && (forceBottom || __forceWin)){
  markProgScroll(); log.scrollTop = log.scrollHeight;
  __chatScrollDiag("settled", log, {stick:true});
  /* replaceChildren 后 content-visibility 的消息可能尚未计入高度（实测
   * scrollHeight==clientHeight）；布局完成再吸底，不能把这个临时 0 当用户意图。 */
  const settleBottom = ()=>{
    if(__batchGen !== __chatBatchGen || log.isConnected === false) return;
    if(!forceBottom && !(Date.now() < window.__forceBottomUntil)) return;
    markProgScroll(); log.scrollTop = log.scrollHeight;
    if(typeof streamFollowResume === "function" && typeof STREAMING !== "undefined" && STREAMING) streamFollowResume(log);
    __chatScrollDiag("layout-bottom", log, {stick:true});
  };
  if(typeof requestAnimationFrame === "function") requestAnimationFrame(()=>requestAnimationFrame(settleBottom));
  setTimeout(settleBottom, 50);
}
}
/* S-4 召回指示器 (对标 Kindroid 紫色脑图标): 点 🧠 展开"这次想起了什么" */
window.toggleMemHits = (idx)=>{
const h = getHistSafe(chatHistKey()); const m = h[idx]; if(!m) return;
const box = document.getElementById("smsg-"+idx); if(!box) return;
const old = box.querySelector(".mmhits");
if(old){ old.remove(); return; }
const rows = [];
(m.memHits||[]).forEach(x=>rows.push(`<div>🧠 ${esc(x.label)}${x.items?` <span class="dim">×${x.items}</span>`:""} <span class="dim">· 记忆</span></div>`));
(m.loreHits||[]).forEach(t=>rows.push(`<div>📖 ${esc(t)} <span class="dim">· 世界书</span></div>`));
if(!rows.length) return;
const p = document.createElement("div"); p.className = "mmhits";
p.innerHTML = `<div class="mmhits-ttl">这次想起了</div>` + rows.join("");
box.querySelector(".msgcol").appendChild(p);
};

/* ==== ST 预设采样锁定/条目页辅助（aibox P1 批；放分段文件守 app.js 3000 行闸） ==== */
/* 采样参数口径：绑定的预设自带 temperature/top_p 时，生成以预设为准
 * （stPresetToCfg/保存逻辑同口径）。设置页输入框改为只读并明示，杜绝「改了被静默覆盖」。 */
function syncSamplingLock(){
const sel = document.getElementById("r_stpreset");
const t = document.getElementById("r_temp"), tp = document.getElementById("r_topp"), hint = document.getElementById("r_sampling_hint");
if(!t || !tp) return;
let pp = null;
try{
  if(sel && sel.value && typeof RP_PRESET !== "undefined"){
    pp = (typeof RP_PRESET.getParams === "function")
      ? RP_PRESET.getParams(sel.value)
      : (function(){ const p0 = RP_PRESET.get(sel.value); return p0 ? p0.params : null; })();
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
const has = !!(pp && (pp.temperature != null || pp.top_p != null));
if(has){
  /* P1-1: 首次上锁前把用户原值记在元素上（设置页重建元素即自然清空）；
   * 解绑时恢复，避免输入框残留预设值、下次保存把用户原参数覆盖掉。 */
  if(t.__preLockVal === undefined) t.__preLockVal = t.value;
  if(tp.__preLockVal === undefined) tp.__preLockVal = tp.value;
  const rc = getRpCfg();
  t.value = pp.temperature != null ? pp.temperature : rc.temperature;
  tp.value = pp.top_p != null ? pp.top_p : rc.topP;
}else{
  /* P1-1: 解绑（或换成不带采样参数的预设）时恢复用户原值 */
  if(t.__preLockVal !== undefined){ t.value = t.__preLockVal; t.__preLockVal = undefined; }
  if(tp.__preLockVal !== undefined){ tp.value = tp.__preLockVal; tp.__preLockVal = undefined; }
}
t.readOnly = has; tp.readOnly = has;
t.style.opacity = has ? .55 : ""; tp.style.opacity = has ? .55 : "";
if(hint){ hint.style.display = has ? "" : "none"; if(has) hint.textContent = "当前预设自带采样参数（温度 " + t.value + " · Top P " + tp.value + "），生成时以预设为准，此处不可改；想自定义请先取消绑定预设，或换用不带采样参数的预设。"; }
}
/* 条目编辑页快照：进入时存，返回时比对，改了没存先确认，不再静默丢失 */
function stPresetEntryFormSnap(){
const g = id => { const el = document.getElementById(id); return el ? el.value : ""; };
return JSON.stringify([g("pe_name"), g("pe_role"), g("pe_pos"), g("pe_depth"), g("pe_content")]);
}
window.stPresetEntryBack = async (pid)=>{
const dirty = window.__peSnap != null && !!document.getElementById("pe_content") && stPresetEntryFormSnap() !== window.__peSnap;
if(dirty && typeof uiConfirm !== "undefined"){
  if(!(await uiConfirm("放弃修改？", "条目内容已修改但未保存，返回将丢失这些修改。", "放弃修改"))) return;
}
window.__peSnap = null;
renderStPresetEntries(pid);
};
/* 内置预设只读：复制一份为我的预设再编辑 */
window.stPresetCloneToMine = (pid)=>{
const src = (typeof RP_PRESET !== "undefined") ? RP_PRESET.get(pid) : null;
if(!src) return;
const p = JSON.parse(JSON.stringify(src));
delete p.builtin;
p.id = "st" + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36);
p.name = (src.name || "预设") + "（我的）";
if(!RP_PRESET.save(p)){ rpToast("复制失败"); return; }
try{ const rc = getRpCfg(); rc.stPreset = p.id; saveRpCfg(rc); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
renderStPresetSel();
renderStPresetEntries(p.id);
rpToast("已复制为「" + p.name + "」，可自由编辑");
};

/* ==== 自 app.js 迁出：ST 预设下拉与只读判定（守 3000 行闸） ==== */
function stPresetReadonly(pid){
try{ const p = (typeof RP_PRESET !== "undefined") ? RP_PRESET.get(pid) : null; return !!(p && p.builtin); }
catch(e){ return false; }
}
function renderStPresetSel(){
const sel = document.getElementById("r_stpreset");
if(!sel || typeof RP_PRESET === "undefined") return;
const cur = getRpCfg().stPreset || "";
let html = `<option value="">不使用（经典组装）</option>`;
const items = (typeof RP_PRESET.listMeta === "function") ? RP_PRESET.listMeta() : RP_PRESET.list();
items.forEach(p=>{
const n = (typeof p.promptCount === "number") ? p.promptCount : (p.prompts||[]).length;
const on = (typeof p.enabledCount === "number") ? p.enabledCount : (p.prompts||[]).filter(e=>e && e.enabled!==false).length;
html += `<option value="${esc(p.id)}" ${p.id===cur?"selected":""}>${esc(p.name)}${p.builtin?"（内置）":""}（${on}/${n} 启用）</option>`;
});
sel.innerHTML = html;
sel.onchange = ()=>{ try{ syncSamplingLock(); }catch(e){ console.warn('[fusheng]', e && e.message || e); } };
}

/* 写卡页两处确认（aibox P1: 原 inline onclick 的 confirm 抽成命名函数） */
window.writerAbandon = async (id)=>{
if(await uiConfirm("放弃写卡", "放弃这次写卡？", "放弃")){ RP_WRITER.delSession(id); showWriter(); }
};
window.writerDelCustom = async (id)=>{
if(await uiConfirm("删除角色卡", "删除这张角色卡？", "删除")){ try{ RP_WRITER.delCustom(id); }catch(e){ rpToast(e.message); return; } showWriter(); }
};

/* ==== 写卡对话发送（自 app.js 迁出, 守 3000 行闸） ==== */
window.sendWriterMsg = async (id)=>{
if(window.__writerBusy){ rpToast("等 Ruby 回复完再发"); return; }
const inp = $("#w_in"); if(!inp) return;
const text = inp.value.trim(); if(!text) return;
const cfg = getCfg(); if(!cfg.key){ llmNeedCfg("chat"); return; }
const s = RP_WRITER.getSession(id); if(!s) return;
s.history.push({role:"user", content:text}); RP_WRITER.saveSession(s);
window.__writerBusy = true;
inp.value = "";
/* 不整页重绘（aibox P1）: 直接往 #wlog 追加气泡——整页重建会打断输入法组字、丢滚动位置;
   再挂一个等待泡, 失败就地改字, 不再只弹 toast 留一条孤零零的用户消息。 */
const log = document.getElementById("wlog");
const bub = (cls, txt)=>`<div class="msg ${cls}"><div class="bub">${esc(txt).replace(/\n/g,"<br>")}</div></div>`;
try{
if(log){
  try{ log.insertAdjacentHTML("beforeend", bub("me", text) + `<div class="msg ai" id="w_wait"><div class="bub dim">Ruby 正在输入…</div></div>`); log.scrollTop = log.scrollHeight; }
  catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
try{
const t = await RP_NET.complete(cfg,
[{role:"system", content: RP_WRITER.interviewPrompt(s.step, s)}]
.concat(s.history.map(m=>({role:m.role, content:m.content}))), 0.8);
const s2 = RP_WRITER.getSession(id);
if(!s2){
  const w = document.getElementById("w_wait");
  if(w) w.outerHTML = `<div class="msg ai"><div class="bub dim">会话已不存在，回复未保存</div></div>`;
  rpToast("会话已不存在，回复未保存");
  return;
}
s2.history.push({role:"assistant", content:t}); RP_WRITER.saveSession(s2);
const w = document.getElementById("w_wait");
if(w) w.outerHTML = bub("ai", t); else writerChat(id);
}catch(e){
const w = document.getElementById("w_wait");
if(w) w.outerHTML = `<div class="msg ai"><div class="bub dim">请求失败：${esc(e.message)}（你的话已保留，可直接重发）</div></div>`;
rpToast("请求失败: "+e.message);
}
}finally{
/* 任何路径（成功 / 失败 / 会话丢失 / DOM 异常）都必须释放写卡发送锁 */
window.__writerBusy = false;
}
};

/* ==== 测试连接（自 app.js 迁出） ==== */
window.testConn = async ()=>{
const cfg = _cfgFromUI();
const box = $("#conn_result");
/* 前置校验（aibox P2）: 地址/Key/模型没填就别发请求, 免得拿一条网络报错让人猜 */
if(!cfg.base || !cfg.key || !cfg.model){
box.innerHTML = `<span class="conn-bad">${icon("x",14)} 先把接口地址、Key 和模型名填好再测试</span>`;
return;
}
const t0 = Date.now();
try{
box.innerHTML = "① 检查地址与 Key…";
await _api("/models", cfg);
box.innerHTML = "① <span class='conn-ok'>" + icon("check",14) + " 地址/Key 有效</span><br>② 测试模型对话…";
const d = await _api("/chat/completions", cfg, "POST", {
model: cfg.model, max_tokens: 8,
messages:[{role:"user", content:"回一个字：好"}],
});
const reply = d.choices && d.choices[0] && d.choices[0].message
? d.choices[0].message.content : "(空)";
box.innerHTML = `① <span class='conn-ok'>${icon("check",14)} 地址/Key 有效</span><br>`
+ `② <span class='conn-ok'>${icon("check",14)} 模型 ${esc(cfg.model)} 可用</span>（${((Date.now()-t0)/1000).toFixed(1)}s，回复：${esc(String(reply).slice(0,20))}）`;
}catch(e){
box.innerHTML = `<span class="conn-bad">${icon("x",14)} ${esc(e.message)}</span><br>`
+ `<span style="color:var(--ink-faint);font-size:calc(12px * var(--fs))">检查地址/Key/模型名，或手机网络/代理。</span>`;
}
};

/* B7: 设置页「本机存储」卡的保留策略 + 写入健康两行。
 * 放在分段文件里而不是 app.js，避免 app.js 增长（3000 行闸由 test_app_split 把守）。
 * 写入失败用 RP_WARN 的全局状态位（Storage.prototype 守卫集中记录，覆盖面见 tools/rp_warn_census.js）。 */
function storageHealthRows(){
let limRow = "";
try{
if(typeof RP_LIMITS !== "undefined"){
limRow = `<div class="storow storow-wrap"><span>保留策略</span><span>平行存档 ≤ ${RP_LIMITS.savesMax()} 份 · 记忆备份 ≤ ${RP_LIMITS.soulBakMax()} 份（超出自动清理最旧）</span></div>`;
}
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
let healthRow = "";
try{
const lf = (typeof RP_WARN !== "undefined" && RP_WARN.status) ? RP_WARN.status().lastFail : null;
let when = "无";
if(lf && lf.ts){
const d = new Date(lf.ts);
when = `${d.getMonth()+1}/${d.getDate()} ${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")} · ${esc(lf.message)}${lf.key ? "（" + esc(String(lf.key).slice(0,24)) + "）" : ""}`;
}
healthRow = `<div class="storow"><span>写入健康<br><small style="color:var(--ink-faint);font-size:calc(11px * var(--fs))">上次本地写入失败（配额满等）会记在这里</small></span><span class="${lf ? "warn" : ""}">${when}</span></div>`;
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
return limRow + healthRow;
}
/* K12: numeric-only product presets. Consumers must still apply K6 independent
 * identity/boundary/guard vetoes. No state writes, gate overrides or scoring here.
 * K9/K10/K11 may read getRelationDifficulty().parameters at settlement time;
 * switching a preset never retroactively recalculates an event or a refusal. */
function getRelationDifficulty(){
  var mode = "canon";
  try{ var saved = JSON.parse(localStorage.getItem("nd_relation_difficulty_v1") || "null");
    if(saved && saved.version === 1 && saved.mode === "gentle") mode = "gentle";
  }catch(e){ /* damaged preference uses the original preset, without overwriting it */ }
  return {mode:mode, parameters:mode === "gentle"
    ? {consequenceScale:0.6, cooldownScale:0.75, recoveryScale:1.25}
    : {consequenceScale:1, cooldownScale:1, recoveryScale:1}};
}
function setRelationDifficulty(mode){
  if(mode !== "canon" && mode !== "gentle") throw new Error("Unknown relation difficulty");
  try{ localStorage.setItem("nd_relation_difficulty_v1", JSON.stringify({version:1, mode:mode})); }
  catch(e){ settingsToast("关系难度保存失败，原设置未改变。请检查本机存储空间。"); return false; }
  settingsToast("关系难度已保存；后续结算读取新参数，已有关系与底线不变。");
  return true;
}
function plotSettingsHTML(){
  const modes={guide:'主线收敛 · 自动判幕和确认卡',anchor_light:'锚点轻引导 · 只提示，不拉回',free:'自由聊 · 仅手动收束'};
  return `<div class="setcard"><h3>剧情引导</h3><div class="field"><label for="plot_mode">剧情档位</label><select id="plot_mode" onchange="if(!setPlotMode(this.value)){this.value=plotMode();settingsToast('保存失败')}">${Object.entries(modes).map(([m,label])=>`<option value="${m}" ${plotMode()===m?'selected':''}>${label}</option>`).join('')}</select></div>${settingsInstantHint()}</div>`;
}
function relationDifficultySettingsHTML(){
  var mode = getRelationDifficulty().mode;
  return `<div class="setcard" id="relation_difficulty_card"><h3>关系难度</h3>`
    + `<div class="field"><label for="relation_difficulty">相处难度</label>`
    + `<select id="relation_difficulty" onchange="if(!setRelationDifficulty(this.value))this.value=getRelationDifficulty().mode">`
    + `<option value="canon"${mode === "canon" ? " selected" : ""}>原著 · 保留阻力与后果</option>`
    + `<option value="gentle"${mode === "gentle" ? " selected" : ""}>柔和 · 后果较轻、修复入口较快</option></select></div>`
    + `<div class="hint">只调整后果、冲突冷却与恢复速度的数值参数；角色身份、目标、阶段条件和底线不变。戒备与仇怨仍能独立否决；切档不清除背叛或敌对，不重算已有事件。</div>`
    + `<div class="hint">首版产品参数，非普适定律。关系档案可查看阶段、趋势、变化原因与下一步建议；精确值在档案的调试入口。</div>`
    + settingsInstantHint() + `</div>`;
}
/* 设置页即时存提示/保存 toast（自 app.js 下沉，守 3000 行闸） */
function settingsInstantHint(){
return `<div class="seg-instant">改完即生效</div>`;
}
function settingsToast(msg){
try{ if(typeof rpToast === "function"){ rpToast(msg); return; } }catch(e){ console.warn('[fusheng]', e && e.message || e); }
try{ alert(msg); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
/* 懒渲染各折叠组初始化函数（自 app.js 下沉，守 3000 行闸） */
window.storeCleanup = async ()=>{
  if(typeof RP_STORE==="undefined" || !RP_STORE.cleanupCopied){ rpToast("当前环境不支持"); return; }
  if(!(await uiConfirm("释放空间", "把已备份到大文件存储的聊天记录/角色卡从 localStorage 里删除，释放空间？聊天记录不受影响（仍可正常读取）。", "清理"))) return;
  try{
    const r = await RP_STORE.cleanupCopied();
    rpToast(`已释放 ${fmtBytes(r.freed)}，清理 ${r.count} 个文件`);
  }catch(e){ rpToast("清理失败："+e.message); }
  showSettings();
};
function settingsInitAppearTail(){
  try{ if(typeof NAVSWIPE !== "undefined") NAVSWIPE.bindSettingsCheckbox(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{ if(typeof observeFontPreviews === "function") observeFontPreviews(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function settingsInitModel(v2on){
  if(v2on && typeof LLM_UI!=="undefined"){ const vb=document.getElementById("llm_v2_box"); if(vb) LLM_UI.mount(vb); }
  else if(typeof LLM_ROLES_UI!=="undefined"){ const lb=document.getElementById("llm_roles_box"); if(lb) LLM_ROLES_UI.mount(lb); }
  try{ if(typeof renderModelTags === "function") renderModelTags(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  const cfgNow = getCfg();
  if(cfgNow.base && cfgNow.key && document.getElementById("c_base")){ fetchModels(true); }
  else {
    try{
      const cached = JSON.parse(localStorage.getItem("nd_models")||"[]");
      const sel = document.getElementById("c_model_sel");
      if(sel && cached.length) sel.innerHTML = cached.map(id=>"<option>"+esc(id)+"</option>").join("");
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
  try{ if(typeof asrSettingsInit === "function") asrSettingsInit(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  settingsBindDirty(["btn_save_cfg","btn_save_asr"]);
}
function settingsModelGroupHTML(v2on, buildApiSecHTML){
  const qcfg = v2on ? "" : ((typeof quickCfgSetCardHTML === "function") ? quickCfgSetCardHTML() : "");
  return qcfg + (v2on ? `<div id="llm_v2_box"></div>` + (typeof asrSettingsCardHTML === "function" ? asrSettingsCardHTML() : "") : buildApiSecHTML() + `<div class="setcard" id="llm_roles_box"></div>`)
    + (typeof RP_SOUL_CFG!=="undefined" ? RP_SOUL_CFG.profilesCardHTML() : "")
    + (v2on ? "" : (typeof LLM_ADV!=="undefined" ? LLM_ADV.cardHTML() : ""));
}
function settingsInitDaily(){
  let nc;
  try{ nc = getNotifyCfg(); }
  catch(e){
    console.warn('[fusheng]', e && e.message || e);
    /* nd_notify_cfg 坏 JSON 时 getNotifyCfg 会抛（JSON.parse 无兜底），这里按默认值继续 */
    nc = {on:false, hours:6, template:"{{npc_name}}：你回来了，{{username}}！"};
  }
  const setEl = (id, v, prop)=>{ const el = document.getElementById(id); if(el) el[prop || "value"] = v; };
  setEl("r_notify_on", !!nc.on, "checked");
  setEl("r_notify_hours", nc.hours||6);
  setEl("r_notify_tpl", nc.template||"");
  if(typeof RP_HB!=="undefined"){
    try{
      const hb = RP_HB.getCfg();
      setEl("r_hb_on", !!hb.enabled, "checked");
      const hf = document.getElementById("r_hb_freq");
      if(hf) hf.innerHTML = Object.keys(RP_HB.FREQS).map(k=>
        `<option value="${esc(k)}"${hb.freq===k?" selected":""}>${esc(RP_HB.FREQS[k].desc || RP_HB.FREQS[k].name)}（约每 ${parseInt(RP_HB.FREQS[k].rounds,10)} 轮）</option>`).join("");
      setEl("r_hb_model", hb.model||"");
      setEl("r_hb_items", (hb.items||[]).join("\n"));
      if(typeof renderHbLog === "function") renderHbLog();
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
  if(typeof settingsBindDirty === "function") settingsBindDirty(["btn_save_notify","btn_save_hb"]);
}
function settingsInitData(){
  try{
    const line = document.getElementById("idbline");
    if(line && typeof RP_STORE!=="undefined"){
      const r = RP_STORE.idbBytes();
      if(r && r.then) r.then(b=>{ if(b!=null) line.children[1].textContent = fmtBytes(b); else line.children[1].textContent = "未启用"; }).catch(()=>{});
      else line.children[1].textContent = "未启用";
    }
    const cl = document.getElementById("idbcopied");
    if(cl && typeof RP_STORE!=="undefined" && RP_STORE.copiedCount){ cl.children[1].textContent = RP_STORE.copiedCount() + " 个大文件"; }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}


/* 显示层 ST 宏替换：优先当前穿越旅人身份名，其次单聊 persona，最后「你」。 */
function displayMacroNames(){
  let userName = "你", charName = "";
  try{
    if(typeof CHAT !== "undefined" && CHAT){
      charName = CHAT.name || "";
      if(CHAT.mode === "traverse" && CHAT.travId && typeof RP_TRAVERSE !== "undefined" && RP_TRAVERSE && typeof RP_TRAVERSE.get === "function"){
        const t = RP_TRAVERSE.get(CHAT.travId);
        if(t){
          const n = (typeof RP_TRAVERSE.playerNameOf === "function") ? RP_TRAVERSE.playerNameOf(t) : "";
          if(n && n !== "我" && n !== "旅人") userName = n;
          if(!charName) charName = t.charName || "";
        }
      }
      if(userName === "你" && typeof RP_PERSONA !== "undefined" && RP_PERSONA && typeof RP_PERSONA.resolve === "function"){
        const p = RP_PERSONA.resolve(CHAT.runId);
        if(p && p.name) userName = p.name;
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return { userName: userName, charName: charName };
}
function applyDisplayMacros(text){
  if(typeof text !== "string" || (!text.includes("{{") && !text.includes("}}"))) return text;
  const n = displayMacroNames();
  try{
    if(typeof RP_PROMPT !== "undefined" && RP_PROMPT && typeof RP_PROMPT.subMacros === "function")
      return RP_PROMPT.subMacros(text, n.charName, n.userName);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return text.replace(/\{\{\s*user\s*\}\}/gi, n.userName).replace(/\{\{\s*char\s*\}\}/gi, n.charName || "角色");
}
window.applyDisplayMacros = applyDisplayMacros;


/* 剧本包开场白：流式显示 + 换一个（regen 强制重走 AI 生成器，轻量预设/放宽判定） */
window.__openLive = "";
window.travOpeningCall = async function(c, m, t, onToken){
  window.__openLive = "";
  var paint = function(){
    try{
      var w = document.getElementById("travOpenWait");
      if(!w) return;
      var b = w.querySelector(".bubble");
      if(!b) return;
      var s = (typeof RP_TRAVERSE !== "undefined" && RP_TRAVERSE.stripSceneMeta) ? RP_TRAVERSE.stripSceneMeta(window.__openLive) : window.__openLive;
      s = String(s || "").trim();
      b.textContent = s ? s.slice(-600) : "正在生成开场…";
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  };
  try{
    if(typeof RP_NET !== "undefined" && typeof RP_NET.stream === "function"){
      return await RP_NET.stream(c, m, {temperature:t}, function(tok){
        window.__openLive += tok; paint(); if(typeof onToken === "function") onToken(tok);
      });
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return await RP_NET.complete(c, m, t);
};
window.regenTravOpening = async function(){
  if(typeof STREAMING !== "undefined" && STREAMING) return;
  if(window.__regenOpeningBusy) return;
  window.__regenOpeningBusy = true;
  if(typeof CHAT === "undefined" || !CHAT || CHAT.mode !== "traverse") return;
  var trav = RP_TRAVERSE.get(CHAT.travId); if(!trav) return;
  var k = chatHistKey(); var h;
  try{ h = getHistSafe(k); }catch(e){ return; }
  if(h.some(function(m){ return m.role === "user"; })){ try{ rpToast("已经有对话了，不能换开场白"); }catch(e){} return; }
  var cfg = getCfg(); if(!cfg || !cfg.key){ try{ rpToast("先设置模型 Key"); }catch(e){} return; }
  var logEl = document.getElementById("chatlog");
  if(logEl && !document.getElementById("travOpenWait")){
    logEl.insertAdjacentHTML("beforeend", '<div class="msg" id="travOpenWait"><div class="msgcol"><div class="bubble dim">正在换开场白…</div></div></div>');
    try{ logEl.scrollTop = logEl.scrollHeight; }catch(e){}
  }
  try{
    var opening = await RP_TRAVERSE.genOpening(trav, cfg, window.travOpeningCall, {
      regen: true, throwOnError: true,
      budget: {maxContext:getRpCfg().maxContext, response:getRpCfg().respTokens,
        preset:getRpCfg().preset, stPreset:resolveStPreset()}
    });
    var parsed = RP_TRAVERSE.parseWsBlock(opening);
    if(parsed.patch) RP_TRAVERSE.saveState(trav.id, RP_TRAVERSE.mergeState(RP_TRAVERSE.getState(trav.id), parsed.patch));
    var h2; try{ h2 = getHistSafe(k); }catch(e){ return; }
    if(h2.some(function(m){ return m.role === "user"; })) return;
    var div = (typeof plotlineDivMsg === "function") ? plotlineDivMsg(trav) : null;
    var msg = {mid:(typeof nextMsgId === "function" ? nextMsgId() : "m" + Date.now().toString(36)),
      role:"assistant", content: parsed.clean || opening, ts: Date.now()};
    saveHist(k, div ? [div, msg] : [msg]);
    var w = document.getElementById("travOpenWait"); if(w) w.remove();
    renderChat(true); renderWsBar();
  }catch(e){
    var w2 = document.getElementById("travOpenWait"); if(w2) w2.remove();
    try{ rpToast("换开场白失败：" + (e.message || e)); }catch(e2){}
  }finally{ window.__regenOpeningBusy = false; }
};
