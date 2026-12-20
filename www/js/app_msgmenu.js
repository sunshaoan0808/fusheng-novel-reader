/* 浮生 · app 分段 10：消息编辑 + 长按消息菜单 + 切换会话/开聊入口
 * v41 从 app.js 原样迁出（原 app.js 第 2866–3078 行，代码未改动）。经典脚本：顶层 function 仍是全局，
 * 顶层 const/let 进共享的全局词法作用域（其它脚本可按裸名访问，但不挂 window）。
 * 加载顺序见 index.html：js/app_*.js 按编号紧挨在 app.js 之前，顺序即原 app.js 内的先后。 */
/* ============ P0-2 消息编辑: 原地改文本; 改用户消息后自动重生成其后 AI 回复 ============ */
window.editMsg = (idx)=>{
if(document.getElementById("live")){ rpToast("等这条生成完再编辑"); return; }
/* 按 id 取气泡：屏蔽段折叠后 DOM 下标与历史下标不再一一对应 */
let el = document.querySelectorAll("#chatlog .msg")[idx];
/* 屏蔽段折叠后 DOM 下标与历史下标会错位：位置取到的气泡 id 对不上就改按 id 取 */
if(!el || (el.id && el.id !== "smsg-"+idx)) el = document.getElementById("smsg-"+idx) || el;
if(!el) return;
const bub = el.querySelector(".bubble"); if(!bub || bub.querySelector("textarea")) return;
let h = null;
try{ h = getHist(chatHistKey()); }catch(e){ rpToast("聊天记录读取失败"); return; }
const m = h[idx]; if(!m) return;
bub.dataset.orig = bub.innerHTML;
bub.innerHTML = `<textarea id="editbox" onclick="event.stopPropagation()" style="width:100%;min-height:80px;background:var(--bg2);border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:8px;font-size:calc(14px * var(--fs))">${esc(m.content)}</textarea>`
+ `<div class="btnrow" style="margin-top:6px" onclick="event.stopPropagation()"><button class="btn" onclick="editMsgSave(${jq(idx)})">保存${m.role==="user"?"并重生成":""}</button>`
+ `<button class="btn ghost" onclick="editMsgCancel(${jq(idx)})">取消</button></div>`;
const ta = document.getElementById("editbox");
if(ta){ ta.focus(); try{ ta.setSelectionRange(ta.value.length, ta.value.length); }catch(e){ console.warn('[fusheng]', e && e.message || e); } }
};
window.editMsgCancel = (idx)=>{
let el = document.querySelectorAll("#chatlog .msg")[idx];
/* 屏蔽段折叠后 DOM 下标与历史下标会错位：位置取到的气泡 id 对不上就改按 id 取 */
if(!el || (el.id && el.id !== "smsg-"+idx)) el = document.getElementById("smsg-"+idx) || el;
if(!el) return;
const bub = el.querySelector(".bubble");
if(bub && ("orig" in bub.dataset)) bub.innerHTML = bub.dataset.orig;
};
/* ============ P0-3 长按消息统一操作菜单 (对标 C.AI 长按菜单) ============ */
window.pinChatMsg = (idx)=>{
if(CHAT.mode !== "single") return;
/* M3: 记忆数据坏形态（short 非数组）时 canPinChatMsg 会在 memory.js 里 forEach 抛错——
 * 本模块先守卫：不崩、不谎报，也不覆盖原坏数据（留待记忆面板自行处理） */
const stGuard = RP_MEM.get(CHAT.runId, CHAT.name);
if(stGuard && stGuard.short != null && !Array.isArray(stGuard.short)){
msgSheet(false);
rpToast("Pin 失败：记忆数据异常");
return;
}
/* Tier2 #5: Pin 上限 5 条 (C.AI "Pin up to 5 messages") */
if(!RP_MEM.canPinChatMsg(CHAT.runId, CHAT.name)){ msgSheet(false); rpToast(RP_MEM.msgPinLimitMsg()); return; }
const h = getHistSafe(chatHistKey());
const m = h[idx]; if(!m) return;
const who = m.role === "user" ? "我" : (CHAT.name || "TA");
const st = RP_MEM.get(CHAT.runId, CHAT.name) || {};
st.short = st.short || [];
let nid = 1;
/* M8: 短条目可能带 LLM 原样写入的字符串 id (memory.js:963), 直接 x.id+1 会变字符串拼接("9"+1="91");
 * 另一份旧数据里可能混入 null/非对象条目, x.id 会抛 TypeError */
st.short.forEach(x=>{ const idn = Number(x && x.id); if(Number.isFinite(idn) && idn >= nid) nid = idn + 1; });
st.short.push({id: nid, time: "手动置顶", ts: Date.now(),
fact: (who + "：" + String(m.content).replace(/<[^>]*>/g, "").slice(0, 120)),
view: "", pin: true});
st.updatedAt = Date.now();
/* M4: RP_MEM.save 返回 false = 配额满且瘦身重试仍败，绝不谎报成功/解锁成就 */
const pinnedOk = RP_MEM.save(CHAT.runId, CHAT.name, st);
msgSheet(false);
if(!pinnedOk){
rpToast("Pin 失败：存储空间不足，记忆未保存");
return;
}
achvUnlock("pin_1");
pinNudge(CHAT.runId, CHAT.name);
rpToast("已 Pin 为长期记忆 📌");
};
let _pressT = null, _pressFired = false;
window.msgPressStart = (ev, idx)=>{
_pressFired = false;
if(_pressT) clearTimeout(_pressT);
_pressT = setTimeout(()=>{ _pressFired = true; msgMenu(idx); }, 550);
};
window.msgPressEnd = ()=>{ if(_pressT){ clearTimeout(_pressT); _pressT = null; } };
window.msgMenu = (idx)=>{
msgPressEnd();
/* M2: 先验消息存在再弹菜单；弹不成就不烧一次性 Pin 教育标记 */
if(!getHistSafe(chatHistKey())[idx]) return;
msgSheet(true, idx);
/* Tier2 #5: 首次长按弹一次教育气泡 (C.AI "To pin a memory, press and hold any chat message...") */
try{
if(!RP_MEM.pinEduSeen()){
RP_MEM.pinEduMark();
const sh = document.getElementById("msgsheet");
if(sh && !sh.querySelector(".pinedu")){
const b = document.createElement("div");
b.className = "pinedu";
b.textContent = RP_MEM.pinEduText(CHAT.name);
b.onclick = ()=>b.remove();
sh.insertBefore(b, sh.firstChild);
setTimeout(()=>{ if(b.parentNode) b.remove(); }, 8000);
}
}
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
};
window.msgSheet = (on, idx)=>{
DimState.set(on ? "sheet" : "chat"); /* L2: 菜单打开时压暗背景; M1: 消息不存在时下方回滚 */
let sh = document.getElementById("msgsheet");
let sc = document.getElementById("msgscrim");
if(!on){
if(sh) closeAnimated(sh, "on");
if(sc) closeAnimated(sc, "on");
return;
}
const h = getHistSafe(chatHistKey());
const m = h[idx];
if(!m){ DimState.set("chat"); return; } /* M1: 坏 idx/坏历史不留永久压暗 */
if(!sh){
sc = document.createElement("div");
sc.id = "msgscrim"; sc.className = "scrim msscrim";
sc.onclick = ()=>msgSheet(false);
document.body.appendChild(sc);
sh = document.createElement("div");
sh.id = "msgsheet"; sh.className = "msgsheet";
document.body.appendChild(sh);
}
const isAI = m.role === "assistant";
const canPin = CHAT.mode === "single";
const rewritable = isAI && String(m.content || "").indexOf("⚠️")!==0 && String(m.content || "").indexOf("【OOC")!==0 && String(m.content || "").indexOf("（已停止")!==0;
const prev = String(m.content).replace(/<[^>]*>/g, "").slice(0, 40);
const item = (fn, ic, label, danger)=>
`<button class="msitem${danger?" danger":""}" onclick="${fn}">${icon(ic,16)} ${label}</button>`;
const close = "msgSheet(false);";
sh.innerHTML = `<div class="mshandle"></div><div class="msprev">${esc(prev)}${String(m.content || "").length>40?"…":""}</div>`
+ (canPin ? item(close+`pinChatMsg(${jq(idx)})`, "pin", "Pin 为长期记忆") : "")
+ (isAI ? item(close+`rateMsg(${jq(idx)},1)`, "thumb-up", m.rating===1?"已赞同":"赞同")
+ item(close+`rateMsg(${jq(idx)},-1)`, "thumb-down", m.rating===-1?"已反对":"反对") : "")
+ (rewritable ? item(close+`rewriteMsg(${jq(idx)})`, "repeat", "改写") : "")
+ item(close+`editMsg(${jq(idx)})`, "edit", "编辑")
+ item(close+`copyMsg(${jq(idx)})`, "copy", "复制")
+ (isAI ? item(close+`ttsMsg(${jq(idx)})`, "volume", "TTS 朗读") : "")
+ item(close+`delMsgAsk(${jq(idx)})`, "trash", "删除", true)
+ item(close+`rewindMsg(${jq(idx)})`, "history", "回溯到这里")
+ item(close+`exclAsk(${jq(idx)})`, "eye-off", "不再参考此条及后续", true);
openAnimated(document.getElementById("msgscrim"));
openAnimated(sh, "on");
};
/* ============ 不再参考（级联屏蔽）：从某条起到末尾整段移出 AI 视野 ============
 * 回溯只能截到末尾；聊歪了又不想重开整局时，用这个把中间一段挖掉。
 * 消息留在历史里可回看（渲染成一条折叠条），但不再发给模型、不参与世界书扫描、
 * 不从中提炼记忆。单聊下若该节点有回溯锚点快照，顺带把记忆/好感/关系/变量回退到
 * 这段之前；没有快照则明确告知记忆不会自动消失。恢复参考只放回上下文，不重算状态。 */
const EXCL_OPEN = new Set();   /* 展开预览的屏蔽段（按段首 mid），只记内存 */
window.exclAsk = async (idx)=>{
if(STREAMING || document.getElementById("live")){ rpToast("正在生成中，等这条回复完成再操作"); return; }
msgSheet(false);
const k = chatHistKey();
let h = null;
try{ h = getHist(k); }catch(e){ rpToast("聊天记录读取失败"); return; }
if(!h || !h[idx]) return;
const n = h.length - idx;
if(!(await uiConfirm("不再参考这些内容？", `从这条起到最后共 ${n} 条消息将不再发给 AI：模型往后当这段没发生过，也不会从中提炼记忆。消息本身保留，随时可以恢复参考。`, "不再参考"))) return;
let stateNote = "";
try{
if(typeof restoreStateForRewind === "function"){
const r = restoreStateForRewind(h, idx - 1);
stateNote = (r && r.restored) ? "，记忆/好感/关系已回退到这段之前" : "；该节点没有状态快照，已提炼的记忆不会自动消失";
}
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
for(let i = idx; i < h.length; i++) if(h[i]) h[i].excluded = true;
saveHist(k, h);
renderChat(false, {noAnim:true});
rpToast(`已不再参考 ${n} 条消息${stateNote}`);
};
window.unexclMsg = (idx)=>{
const k = chatHistKey();
let h = null;
try{ h = getHist(k); }catch(e){ rpToast("聊天记录读取失败"); return; }
if(!h || !h[idx] || !h[idx].excluded) return;
let n = 0;
for(let i = idx; i < h.length && h[i] && h[i].excluded; i++){ delete h[i].excluded; n++; }
EXCL_OPEN.delete(String(h[idx].mid || h[idx].id || idx));
saveHist(k, h);
renderChat(false, {noAnim:true});
rpToast(`已恢复参考 ${n} 条消息（记忆与好感不会自动重算）`);
};
window.exclToggle = (idx)=>{
const k = chatHistKey();
let h = null;
try{ h = getHist(k); }catch(e){ return; }
if(!h || !h[idx]) return;
const key = String(h[idx].mid || h[idx].id || idx);
if(EXCL_OPEN.has(key)) EXCL_OPEN.delete(key); else EXCL_OPEN.add(key);
renderChat(false, {noAnim:true});
};
window.editMsgSave = async (idx)=>{
/* P2-2: 与在飞流互斥——流式中保存编辑会并发改同一批消息 */
if(STREAMING || document.getElementById("live")){ rpToast("正在生成中，等这条回复完成再编辑"); return; }
const ta = document.getElementById("editbox");
const nv = ta ? ta.value : "";
if(!nv.trim()){ rpToast("内容不能为空"); return; }
const k = chatHistKey();
let h = null;
try{ h = getHist(k); }catch(e){ rpToast("聊天记录读取失败"); return; }
const m = h[idx]; if(!m) return;
achvUnlock("edit_1");
if(m.role !== "user"){
revertMessageFavor(m);
// AI 消息: 只改文本, 不触发重生成; 保留 swipe 变体数组/评分
m.content = nv;
m.candidates = Array.isArray(m.candidates) ? m.candidates : [nv];
m.ci = Math.max(0, Math.min(m.candidates.length - 1, Number(m.ci) || 0));
m.candidates[m.ci] = nv;
saveHist(k, h); renderChat();
return;
}
// 用户消息: 截掉其后所有消息, 弹出本条, 用现有发送管线重生成
const cfg0 = getCfg();
if(!cfg0.key || !cfg0.base || !cfg0.model){ llmNeedCfg("chat"); return; }
const after = h.length - 1 - idx;
if(!(await uiConfirm("保存并重生成？", `将删除其后的 ${after} 条消息。`, "保存并重生成"))) return;
/* U2: 快照只留在本轮内存中，不建立任何存档键；失败时恢复截断前的完整历史。 */
const snapshot = h.slice();
const rollback = ()=>{
saveHist(k, snapshot);
renderChat(false, {noAnim:true});
rpToast("生成失败，已恢复编辑前的聊天记录");
};
const um = h[idx];
saveHist(k, h.slice(0, idx));
// 保留原消息的旁白/代发言身份
const keepNarr = CHAT.narrMode, keepSpk = CHAT.asSpeaker;
CHAT.narrMode = (um.mtype === "narr");
CHAT.asSpeaker = um.speaker || null;
try{
const ok = await sendChatText(nv);
if(ok === false) rollback();
}catch(e){ rollback(); }
finally{ CHAT.narrMode = keepNarr; CHAT.asSpeaker = keepSpk; }
};
/* M4: 长文本折叠开关 */
window.foldToggle = (btn, idx)=>{
const b = btn.closest(".bubble"); if(!b) return;
const collapsed = b.classList.toggle("collapsed");
btn.textContent = collapsed ? "展开全文" : "收起";
/* I4: 展开态写回 m.foldOpen, 重渲染后保持（收起时删字段, 缺省即折叠） */
if(typeof idx !== "number") return;
try{
  const k = chatHistKey();
  const h = getHist(k);
  const m = h && h[idx];
  if(!m) return;
  if(collapsed) delete m.foldOpen; else m.foldOpen = true;
  /* P2-1: 手动收起时同步清掉搜索自动展开的内存标记，否则重渲染又会被撑开 */
  if(collapsed && window.__searchUnfold) window.__searchUnfold.delete(String(m.mid || m.id || idx));
  saveHist(k, h);
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
};
window.toggleTools = (ev, idx)=>{
/* 沉浸式呼出栏的点按：吞掉，不弹编辑栏 */
if(window.__barsRevealTs && Date.now() - window.__barsRevealTs < 600){
  window.__barsRevealTs = 0;
  return;
}
if(_pressFired){ _pressFired = false; return; }
/* P2: 打字机动画中点气泡 = 立即打断完成 */
if(typeof twFinish!=="undefined" && TW.timer && TW.idx===idx){ twFinish(); return; }
if(ev.target.closest(".msgtools") || ev.target.closest(".swipe")) return;
let el = document.querySelectorAll("#chatlog .msg")[idx];
/* 屏蔽段折叠后 DOM 下标与历史下标会错位：位置取到的气泡 id 对不上就改按 id 取 */
if(!el || (el.id && el.id !== "smsg-"+idx)) el = document.getElementById("smsg-"+idx) || el;
if(!el) return;
const was = el.classList.contains("show-tools");
document.querySelectorAll("#chatlog .msg").forEach(m=>m.classList.remove("show-tools"));
if(!was) el.classList.add("show-tools");
};
window.switchChat = (v)=>{
/* P0-4: 切会话前先取消在飞的流，否则旧流的 token 会写进新会话（串台）且旧流不可取消 */
abortStreaming();
const [runId, name] = v.split("|");
/* run 数据按需加载：冷启动从抽屉切到还没拉过的书，先补数据再渲染 */
if(isRealRun(runId) && !runReady(runId)){
  if(guardRun(runId, function(){ switchChat(v); })) return;
}
CHAT = {mode:"single", runId, name, members:[], forcedSpeaker:null};
/* P2-14: 指针写失败（配额满）不应中断切换，最坏只是下次冷启动回不到这个会话 */
try{ localStorage.setItem("nd_chat_last", v); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
showChat();
};
/* P0-1: 抽屉"切换角色"按钮改事件委托 —— runId/name 经 data-* 属性传递（esc 转义引号），
 * 不再拼进 onclick 字符串；委托绑在 document 上一次，drawer 每次重建 innerHTML 不受影响。 */
if(typeof document!=="undefined" && document.addEventListener){
document.addEventListener("click", (e)=>{
const b = e.target && e.target.closest ? e.target.closest("[data-swrun]") : null;
if(!b || !b.dataset) return;
switchChat(b.dataset.swrun + "|" + b.dataset.swname);
});
}
/* 卡面「入戏」入口（2026-11-25 借鉴 Tipsy 卡面多入口）：先开入戏再进聊天，
 * 横幅与选项在 showChat/renderChat 里按状态自动生效。 */
window.chatWithScene = (runId, name)=>{
try{ if(typeof RP_SCENEPLAY !== "undefined") RP_SCENEPLAY.setOn(runId, name, true); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
chatWith(runId, name);
};
window.chatWith = (runId, name)=>{
/* 蒸馏包的角色卡存在 distill_* 命名空间里，模块是按需加载的：
   冷启动后直接开聊蒸馏包时先把它们拉起来，否则 findCard 找不到卡。 */
if(typeof runId === "string" && runId.indexOf("distill_") === 0 && typeof DISTILL_PACKAGE === "undefined"){
  view.innerHTML = `<div class="empty">正在加载蒸馏模块…</div>`;
  RP_LAZY.ensureGroup("distill").then(__navGuard(function(){ chatWith(runId, name); }))
    .catch(__navGuard(function(e){ view.innerHTML = `<div class="empty">蒸馏模块加载失败<br><span style="font-size:calc(12px * var(--fs))">${escH(e.message)}</span></div>`; }));
  return;
}
/* run 数据按需加载（data.js 拆包）：真蒸馏 run 未就绪时先拉数据再开聊。
   imported/custom 没有 run 文件，isRealRun 排除，不会误发 404。 */
if(isRealRun(runId) && !runReady(runId)){
  if(guardRun(runId, function(){ chatWith(runId, name); })) return;
}
/* P1 开场选择器：多开场卡片且非指定开场进入时，先弹半屏选开场 */
if(window.__pendingOpening == null){
let ops = [];
try{ ops = cardOpenings(runId, name); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(ops.length > 1){ openSheet(true, runId, name); return; }
}
startChat(runId, name);
};
function startChat(runId, name){
/* 续聊语义（2026-12-12 真机 bug）：打开已有历史的角色聊天 = 接着聊，不重开。
 * - 同一聊天再次进入（续玩卡/最近聊天/小助手 open_chat 的兜底）保留 CHAT 上的
 *   视角/场景等现场字段，只补导航，绝不重写历史；
 * - 换角色前先取消在飞的流，避免旧流 token 写进新会话（串台）；
 * - 目标已有历史时清掉可能残留的待开场标记；只有确实无历史才允许新开场。
 * 历史键仍是 nd_chat_<runId>_<name>（chatKey），showChat 读到非空即按续聊渲染。 */
var same = false;
try{
same = !!(typeof CHAT !== "undefined" && CHAT && CHAT.mode === "single" &&
CHAT.runId === runId && CHAT.name === name);
}catch(e){ same = false; }
var hasHist = false;
try{
hasHist = !!(typeof chatKey === "function" && typeof getHist === "function" &&
(getHist(chatKey(runId, name)) || []).length);
}catch(e){ hasHist = true; } /* 读失败按"有历史"保护：宁可续聊，也不新开场覆盖 */
if(hasHist && window.__pendingOpening != null) window.__pendingOpening = null;
if(same){
try{ if(typeof loadPov === "function") loadPov(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
try{ localStorage.setItem("nd_chat_last", `${runId}|${name}`); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
setNav("chat");
return;
}
try{ if(typeof abortStreaming === "function") abortStreaming(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
CHAT = {mode:"single", runId, name, members:[], forcedSpeaker:null};
loadPov();
LAST_STATS = null;
try{ localStorage.setItem("nd_chat_last", `${runId}|${name}`); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
setNav("chat");
}
