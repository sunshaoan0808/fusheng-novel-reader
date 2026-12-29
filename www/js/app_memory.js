/* 浮生 · app 分段 15：记忆事件簿、记忆日记、事实增改删、记忆转小说
 * v41 从 app.js 原样迁出（原 app.js 第 4552–5053 行，代码未改动）。经典脚本：顶层 function 仍是全局，
 * 顶层 const/let 进共享的全局词法作用域（其它脚本可按裸名访问，但不挂 window）。
 * 加载顺序见 index.html：js/app_*.js 按编号紧挨在 app.js 之前，顺序即原 app.js 内的先后。 */
/* ============ 记忆事件簿 (对标 Talkie Memory Album + C.AI 记忆 Pin) ============ */
let ALBUM = {runId:null, name:null, back:null};
let ALBUM_KIND = ""; /* Tier2 #14: 事件分型筛选，空=全部 */
window.albumKindFilter = (k)=>{ ALBUM_KIND = k || ""; renderAlbum(); };
/* 滚动保持（2026-11-28）：__albShownKey=当前在屏的事件簿；__albScrollPos=
   进编辑表单前存的列表位置，返回时由 renderAlbum 恢复一次（消费即清零） */
let __albShownKey = "";
let __albScrollPos = 0;
/* P2 修复(polish/memory-qwen): 本模块当前在屏页令牌(album|k / novel3|k / form)，
 * 长 await(retryMemAnalyze/小说生成)完成后只在令牌仍是发起时页面才重渲，
 * 不再把用户劫持回事件簿/工坊、不冲掉正在编辑的表单。 */
let __memPage = "";
let __albumGeneration = 0;
window.openAlbum = (runId, name, back)=>{
ALBUM = {runId:runId, name:name, back:(typeof back==="function"?back:null)};
/* P10 修复(polish/memory-qwen): 上一册的事件分型筛选(ALBUM_KIND)曾泄漏到新角色,
 * 新册事件被隐性过滤成「暂无」; 开册时重置为「全部」。 */
ALBUM_KIND = "";
__albShownKey = ""; __albScrollPos = 0;
if(window.__scrollKeepReset) window.__scrollKeepReset();
renderAlbum();
};
function albumBack(){
__albumGeneration++;
__albShownKey = ""; __albScrollPos = 0; __memPage = "";
if(ALBUM.back) ALBUM.back();
else showChat();
}
/* ============ Tier3-23: 记忆日记（Memory Diary 形态）============
 * auto-memories（自动抽取）/ pinned-memories（Pin/永久）两节，按时间倒序，日期分组头 */
function diaryTs(m){ /* 条目时间戳：ts 优先，其次解析 time 文本，否则 0（未知时间） */
if(m && m.ts) return m.ts;
if(m && m.time){ const t = Date.parse(m.time); if(!isNaN(t)) return t; }
return 0;
}
function diaryDayLabel(ts){
if(!ts) return "未知时间";
const d = new Date(ts), now = new Date();
const day = (x)=> new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
const diff = Math.round((day(now) - day(d)) / 86400e3);
const md = (d.getMonth() + 1) + "月" + d.getDate() + "日";
if(diff === 0) return "今天 · " + md;
if(diff === 1) return "昨天 · " + md;
if(d.getFullYear() === now.getFullYear()) return md;
return d.getFullYear() + "年" + md;
}
function diarySectionHTML(title, ic, items, evCard){
if(!items.length) return "";
const sorted = items.slice().sort((a,b)=>diaryTs(b) - diaryTs(a));
let html = "", lastDay = null;
sorted.forEach(m=>{
const day = diaryDayLabel(diaryTs(m));
if(day !== lastDay){ html += `<div class="diary-day">${esc(day)}</div>`; lastDay = day; }
html += evCard(m);
});
return `<h2 class="sec">${icon(ic,14)} ${title}</h2><div class="timeline">${html}</div>`;
}
/* A2 只读出处 UI：展开态仅在内存；不把展示元数据写回记忆。 */
function memorySourceScopeMatches(runId, name){
  if(typeof CHAT === "undefined" || !CHAT) return false;
  if(CHAT.mode === "traverse") return runId === "trav" && String(name) === String(CHAT.travId);
  if(CHAT.mode === "group"){
    const members = CHAT.members || [];
    const scope = "group:" + encodeURIComponent(String(CHAT.runId || "")) + "|" +
      members.map(m=>encodeURIComponent(String(m))).sort().join("|");
    return String(runId) === scope && members.indexOf(name) >= 0;
  }
  return String(runId) === String(CHAT.runId) && String(name) === String(CHAT.name);
}
function memorySourceHistory(runId, name){
  if(memorySourceScopeMatches(runId, name) && typeof chatHistKey === "function" && typeof getHist === "function"){
    try{ const h = getHist(chatHistKey()); return Array.isArray(h) ? h : []; }catch(e){ return []; }
  }
  return typeof RP_MEM !== "undefined" && RP_MEM.sourceHistory ? RP_MEM.sourceHistory(runId, name) : [];
}
function memorySourceBadge(entry, history, runId, name){
  if(!entry || !entry.src) return ""; // 旧数据没有出处，不猜来源
  const ref = entry.src;
  const complete = ref.msgId != null && !!ref.stamp;
  const status = complete && RP_MEM.sourceStatus ? RP_MEM.sourceStatus(entry, history) : "unverified";
  const label = status === "verified" ? "出处已验证" : status === "invalid" ? "出处已失效" : "出处未验证";
  const badge = `<span class="badge${status === "invalid" ? " warn" : ""}">${label}</span>`;
  if(!complete || !memorySourceScopeMatches(runId, name)) return badge;
  // data 属性传参，不把消息 id/姓名直接拼进可执行 JS。
  return badge + ` <button type="button" class="btn ghost" data-source-run="${esc(runId)}" data-source-name="${esc(name)}" data-source-ref="${esc(JSON.stringify(ref))}" onclick="memorySourceJump(this)">跳回原消息</button>`;
}
window.memorySourceJump = async function(button){
  const notice = text=>{ if(typeof rpToast === "function") rpToast(text); return false; };
  let runId, name, ref;
  try{
    runId = button.getAttribute("data-source-run"); name = button.getAttribute("data-source-name");
    ref = JSON.parse(button.getAttribute("data-source-ref"));
  }catch(e){ return notice("出处未验证，无法跳转"); }
  if(!memorySourceScopeMatches(runId, name)) return notice("只能跳转当前会话的原文");
  const locate = ()=>{
    const h = memorySourceHistory(runId, name);
    const idx = h.findIndex(m=>m && String(m.mid || m.id) === String(ref && ref.msgId));
    if(idx < 0) return {error:"原文已不在当前历史"};
    if(!ref.stamp) return {error:"出处未验证，无法跳转"};
    if(RP_MEM.sourceStatus({src:ref}, h) !== "verified") return {error:"原文已修改，出处已失效"};
    return {idx:idx, m:h[idx]};
  };
  let hit = locate(); if(hit.error) return notice(hit.error);
  if(!window.__searchUnfold) window.__searchUnfold = new Set();
  window.__searchUnfold.add(String(hit.m.mid || hit.m.id || hit.idx));
  await showChat();
  // 等首屏的 deferScroll rAF 吸底结束，再定位，避免下一帧把原文拽回底部。
  if(typeof requestAnimationFrame === "function") await new Promise(resolve=>requestAnimationFrame(resolve));
  // showChat 可异步加载；完成后再次核实会话和原文，不能定位到新会话的同号消息。
  if(!memorySourceScopeMatches(runId, name)) return notice("只能跳转当前会话的原文");
  hit = locate(); if(hit.error) return notice(hit.error);
  renderChat(false, {all:true, noAnim:true, force:true});
  const el = document.getElementById("smsg-" + hit.idx);
  if(!el || !el.scrollIntoView) return notice("原文暂未显示，请重试");
  if(typeof markProgScroll === "function") markProgScroll();
  el.scrollIntoView({block:"center"});
  return true;
};
window.albumReview = (ids,decision)=>{
  const ok = RP_MEM.review(ALBUM.runId,ALBUM.name,ids,decision);
  if(!ok) rpToast('记忆未保存，请刷新后重试');
  renderAlbum();
};
function renderAlbum(){
__albumGeneration++;
const runId = ALBUM.runId, nm = ALBUM.name;
/* 滚动保持：本页内动作（置顶/永久/删除/筛选）都走全量重渲，旧版结尾无条件
   scrollTo(0,0)，点列表深处一条就被弹回页首（真机实报）。同簿重渲保留位置：
   活位置优先；刚从编辑表单返回时活位置≈0，改用进表单前存的位置。 */
const __albKey = runId + "|" + nm;
const __keepPos = (__albShownKey === __albKey);
const __liveTop = Math.max(window.scrollY || 0, view.scrollTop || 0);
const __savedTop = __albScrollPos; __albScrollPos = 0;
const __keepTop = __keepPos ? (__liveTop > 0 ? __liveTop : __savedTop) : 0;
__backAction = ()=>albumBack();
document.body.classList.remove("chatmode","immersive"); /* P2-1: 切页同时清 immersive, 不留残 */
let st = RP_MEM.get(runId, nm);
/* LeanMem: 事件簿打开时确保三库已迁移 (幂等), 展示分流结果 */
if(st && RP_MEM.leanmemOn && RP_MEM.leanmemOn()) st = RP_MEM.migrate3(runId, nm, st);
const short = (st && st.short) || [];
const pinned = short.filter(m=>m.pin);
const rest = short.filter(m=>!m.pin);
const h = memorySourceHistory(runId, nm);
const flagged = new Set();
const sourceBadge = (e)=>memorySourceBadge(e, h, runId, nm) + (flagged.has(e) ? ' <span class="badge warn">疑似冲突</span>' : '');
let up = 0, dn = 0;
h.forEach(m=>{ if(m.role==="assistant"){ if(m.rating===1) up++; else if(m.rating===-1) dn++; } });
titleEl.innerHTML = icon("books")+" 记忆事件簿"; subEl.textContent = nm + " · 记忆日记";
/* P1-8: 长期记忆库用量条 */
const ms = RP_MEM.memStats(runId, nm);
const muPct = Math.min(100, Math.round(ms.events / Math.max(1, ms.shortMax) * 100));
const muBar = `<div class="mem-usage"><div class="mu-bar"><div class="mu-fill" style="transform:scaleX(${(muPct)/100})"></div></div>
<div class="mu-label">长期记忆 ${ms.events}/${ms.shortMax} · 置顶 ${ms.pinned}/${ms.pinMax} · 长远印象 ${ms.longN}/1</div></div>`
+ (ms.pinned >= ms.pinMax ? `<div class="hint warn">置顶已达 ${ms.pinned} 条, 建议整理：取消不重要的置顶, 让最重要的记忆排在前面。（只是提醒, 不会禁止继续置顶）</div>` : "");
/* Tier2 #19: 记忆快照状态行 (对标猫箱 BotMemorySnapshot 状态机) */
const msl = RP_MEM.memStatusLine(runId, nm);
const memStatusHtml = (msl.state !== "idle")
? `<div class="memstatus ${msl.state}"${msl.state==="fail"?' onclick="retryMemAnalyze()" style="cursor:pointer"':""}>${esc(msl.text)}</div>` : "";
const memPausedNow = (typeof RP_MEM !== "undefined" && RP_MEM.collectPaused) ? RP_MEM.collectPaused() : false;
const memPauseHtml = "<div class=\"memstatus" + (memPausedNow ? " fail" : "") + "\" style=\"cursor:pointer\" onclick=\"toggleMemPause()\">"
+ (memPausedNow ? "⏸ 记忆收集已暂停（点此恢复）：聊天照常，旧记忆照常使用，只是不再记新事" : "🧠 记忆收集开启中（点此暂停）：暂停后不再记新事，旧记忆照常使用") + "</div>";
const memStatusHtmlFull = memStatusHtml + memPauseHtml;
const evCard = (m)=>{
const id = m.id;
return `<div class="tl-item${m.pin?" gold":""}"><div class="card alb-event${m.pin?" pinned":""}">`
+ `<div class="alb-time">${esc(m.time||"往事")}${m.pin ? ' <span class="badge warn">' + icon("pin",12) + ' 置顶</span>' : ""}</div>`
+ `<div class="alb-fact">${esc(m.fact||"")}</div>`
+ (m.view?`<div class="alb-view">此刻看法：${esc(m.view)}</div>`:"")
+ `<div class="btnrow" style="margin-top:8px">`
+ `<button class="btn ghost" onclick="memPin(${jq(id)})">${m.pin?"取消置顶":icon("pin",14)+" 置顶"}</button>`
+ `<button class="btn ghost" onclick="memEditForm(${jq(id)})">✏️ 编辑</button>`
+ `<button class="btn ghost" onclick="memCopyCard(${jq(id)})">📋 复制卡片</button>`
+ `<button class="btn danger" onclick="memDel(${jq(id)})">删除</button>`
+ `</div></div></div>`;
};
const apexAlb = (typeof RP_APEX !== "undefined") && (getRpCfg().apex !== false) && !!(st && st.migrated3);
const P3alb = (apexAlb ? RP_APEX.latestOf(st.profile3) : ((st && st.profile3) || [])).filter(x=>!(x && x.void));
const E3alb = (apexAlb ? RP_APEX.latestOf(st.event3) : ((st && st.event3) || [])).filter(x=>!(x && x.void));
const R3alb = (apexAlb ? RP_APEX.latestOf(st.record3) : ((st && st.record3) || [])).filter(x=>!(x && x.void));
/* 第 3 项: profile3 relationship 段分段渲染 (stage/boundaries/type/communicationPreferences/currentLocation) */
const relSeg = (p)=>{
const r = p && p.relationship; if(!r) return "";
const parts = [["stage","阶段"],["boundaries","边界"],["type","类型"],["communicationPreferences","沟通偏好"],["currentLocation","当前位置"]]
.filter(kv=>r[kv[0]]).map(kv=>kv[1]+"："+r[kv[0]]);
return parts.length ? `<div class="alb-sub">关系 · ${esc(parts.join("；"))}</div>` : "";
};
/* 第 3 项: event3 结构化字段分段渲染 (老数据缺字段=undefined, 容错跳过) */
const evStruct = (e)=>{
const L = (typeof RP_LOREBOOK !== "undefined") ? RP_LOREBOOK.EVENT_FIELD_LABELS : null;
const keys = ["location","participants","agreements","type","status","emotionalTone","attitudeToUser","relationshipImpact"];
const fb = {location:"地点",participants:"参与者",agreements:"约定与任务",type:"类型",status:"状态",emotionalTone:"情感基调",attitudeToUser:"对用户的态度",relationshipImpact:"关系影响"};
const parts = keys.filter(k=>e && e[k]).map(k=>((L&&L[k])||fb[k])+"："+e[k]);
return parts.length ? `<div class="alb-sub">${esc(parts.join("；"))}</div>` : "";
};
/* 第 4 项: Facts 独立分区 (自动区/手动区, 带分类标签, 可编辑/手动添加) */
if(typeof RP_SOUL_MEM !== 'undefined'){
  RP_SOUL_MEM.detectConflicts(null,{profile3:P3alb,event3:E3alb}).forEach(pair=>{
    flagged.add(pair.left); flagged.add(pair.right);
  });
}
const pending = st && Array.isArray(st.pending) ? st.pending : [];
const reviewHtml = !pending.length ? '' : `<div class="card"><h2 class="sec">待确认 · ${pending.length}</h2>
<p>确认前不用于对话。忽略后不写入记忆。</p>
<button class="btn" onclick="albumReview([${jq(pending.map(x=>Number(x.id)).join(','))}],'confirmed')">批量确认</button>`
+ pending.map(x=>{
  const e=x.entry, id=Number(x.id);
  const summary=e.text || e.gist || [e.topic,e.state].filter(Boolean).join('：');
  return `<div class="alb-fact">${esc(summary)}${sourceBadge(e)}${relSeg(e)}${evStruct(e)}
    <div class="btnrow"><button class="btn" onclick="albumReview([${jq(id)}],'confirmed')">确认</button>
    <button class="btn ghost" onclick="albumReview([${jq(id)}],'ignored')">忽略</button></div></div>`;
}).join('') + '</div>';
const factsHtml = (()=>{
if(!(st && st.migrated3)) return "";
const gf = RP_MEM.getFacts(st), fz = RP_MEM.factsChars(st), fmax = RP_MEM.FACTS_MAX_CHARS;
const factRow = (f)=>`<div class="alb-fact">· ${f.pin?`<span class="badge warn">${icon("pin",12)} 置顶</span> `:""}<span class="badge">${esc(f.cat||"其他")}</span> ${esc(f.text||"")}${sourceBadge(f)}`
+ `<div class="btnrow" style="margin-top:6px"><button class="btn ghost" onclick="toggleFactPin(${jq(f.id)})">${f.pin?"取消置顶":"置顶"}</button><button class="btn ghost" onclick="factForm(${jq(f.id)})">编辑</button><button class="btn danger" onclick="factDel(${jq(f.id)})">删除</button></div></div>`;
const edu = `<div class="facts-edu">角色会留意聊天中的细节——外貌、怪癖、关系等，自动记成事实并随时间更新；你也可以随时编辑或补充。`
+ `<details><summary>原文说明 (C.AI)</summary>`
+ `<div class="facts-en">"Your Characters pay attention. As you chat, they pick up on details about everyone mentioned in the conversation - appearance, quirks, relationships, and more. These facts update automatically over time."</div>`
+ `<div class="facts-en">"You can edit or add facts about Characters whenever you want."</div>`
+ `<div class="facts-en">"Changes are captured automatically, kept up to date, and always editable."</div>`
+ `</details></div>`;
return `<h2 class="sec">事实 Facts</h2><div class="card">${edu}`
+ `<div class="alb-time">自动事实 · ${gf.auto.length} 条（聊天中自动抽取更新）</div>`
+ (gf.auto.map(factRow).join("") || '<div class="empty">多聊几句，事实会自动出现在这里</div>')
+ `<div class="alb-time" style="margin-top:8px">手动事实 · ${gf.manual.length} 条（你亲手添加）</div>`
+ (gf.manual.map(factRow).join("") || '<div class="empty">暂无</div>')
+ `<div class="btnrow" style="margin-top:8px"><button class="btn" onclick="factForm()">+ 添加事实</button></div>`
+ `<div class="hint">事实总字数 ${fz}/${fmax}，超限请删除或缩短一条事实。</div>`
/* 用量条（2026-11-25 借鉴 Tipsy 记忆 meter）：字数与置顶数各一条细进度条 */
+ (()=>{ const pinN = gf.auto.concat(gf.manual).filter(f=>f.pin).length, pmax = RP_MEM.FACT_PIN_MAX;
  const bar = (label, v, mx)=>`<div class="memmeter"><span class="mm-label">${label}</span><span class="mm-bar"><i style="width:${mx>0?Math.min(100, Math.round(v*100/mx)):0}%"></i></span><span class="mm-num">${v}/${mx}</span></div>`;
  return bar("事实字数", fz, fmax) + bar("置顶事实", pinN, pmax); })()
+ `</div>`;
})();
const P3stable = P3alb.filter(p=>!RP_MEM.isFactEntry(p));
const apexHist = (arr, id, fmt)=>{
  if(!apexAlb || typeof RP_APEX === "undefined") return "";
  const vers = RP_APEX.versionsOf(arr || [], id);
  if(vers.length <= 1) return "";
  const olds = vers.slice(0, -1).reverse().map(v=>`<div class="alb-fact" style="opacity:.62">v${v.v||1} · ${v.void?"（已作废）":""}${esc(fmt(v))}</div>`).join("");
  return `<details class="alb-hist"><summary>历史版本（${vers.length - 1}）</summary>${olds}</details>`;
};
/* Tier2 #14: 事件分型筛选 (对标星野记忆 card kind); Tier2 #10: 永久记忆按钮 */
const kindChips = `<div class="kindchips">` + ["", "事件", "心情", "关系", "初见"].map(k=>
`<button class="kindchip${ALBUM_KIND===k?" on":""}" onclick="albumKindFilter('${jq(k)}')">${k||"全部"}</button>`).join("") + `</div>`;
const E3shown = ALBUM_KIND ? E3alb.filter(e=>RP_MEM.kindLabel(e)===ALBUM_KIND) : E3alb;
const ev3Card = (e)=>{
const kind = RP_MEM.kindLabel(e);
return `<div class="alb-fact">· ${esc((e.t_anchor?e.t_anchor+" ":"")+(e.topic||""))}${e.state?" —— "+esc(e.state):""}${evStruct(e)}`
+ ` <span class="badge">${kind}</span>${sourceBadge(e)}`
+ (e.perm?` <span class="badge warn">${icon("pin",12)} 永久</span>`:"")
+ `${(e.merged||0)>1?` <span class="badge">合并×${e.merged}</span>`:""}${(e.v||1)>1?` <span class="badge">v${e.v}</span>`:""}`
+ (e.supersededBy != null && e.supersededBy !== "" ? ` <span class="badge warn">已替代 · ${esc(String(e.supersededBy))}</span><button class="btn ghost" onclick="eventRestore(${jq(e.id)})">恢复</button>` : `<button class="btn ghost" onclick="eventSupersedeForm(${jq(e.id)})">替代旧条目</button>`)
+ `<div class="btnrow" style="margin-top:6px"><button class="btn ghost" onclick="toggleEventPerm(${jq(e.id)})">${e.perm?"取消永久":"设为永久"}</button><button class="btn ghost" onclick="storeForm('event3',${jq(e.id)})">编辑</button><button class="btn danger" onclick="storeDel('event3',${jq(e.id)})">删除</button></div></div>`
+ apexHist(st.event3,e.id,x=>(x.t_anchor?x.t_anchor+" ":"")+(x.topic||"")+(x.state?" —— "+x.state:""));
};
view.innerHTML = `<button class="back" onclick="albumBack()">${icon("back")} 返回</button>
${muBar}
${memStatusHtmlFull}
${reviewHtml}

<div class="alb-stats">${icon("brain",14)} ${short.length} 条记忆 · ${icon("pin",14)} ${pinned.length} 条置顶 · ${icon("thumb-up",14)} ${up} ${icon("thumb-down",14)} ${dn}</div>`
+ ((st && st.migrated3) ? (()=>{ const ms = RP_MEM.memStats(ALBUM.runId, ALBUM.name);
  const pinF = RP_MEM.getFacts(st).auto.concat(RP_MEM.getFacts(st).manual).filter(f=>f.pin).length;
  const permE = E3alb.filter(e=>e && e.perm).length;
  return `<div class="alb-stats">用量概览：画像 ${ms.profileN} · 事件 ${ms.event3N} · 记录 ${ms.recordN} · 置顶事实 ${pinF}/${RP_MEM.FACT_PIN_MAX} · 永久事件 ${permE}/${RP_MEM.PERM_MAX}</div>`; })() : "")
+ (st && st.mood && st.mood.state
? `<div class="card alb-mood"><div class="alb-time">当前心境</div><div class="alb-fact">${esc(st.mood.state)}${st.mood.filter?" —— "+esc(st.mood.filter):""}</div></div>` : "")
+ ((st && st.migrated3)
? `<h2 class="sec">三库记忆（LeanMem 分流）</h2>`
+ `<div class="card"><div class="alb-time">画像库 · 稳定事实 ${P3stable.length} 条${apexAlb ? "（版本链）" : ""}</div>`
+ (P3stable.map(p=>`<div class="alb-fact">· ${esc(p.text||"")}${sourceBadge(p)}${relSeg(p)}${(p.v||1)>1?` <span class="badge">v${p.v}</span>`:""}<div class="btnrow" style="margin-top:6px"><button class="btn ghost" onclick="storeForm('profile3',${jq(p.id)})">编辑</button><button class="btn danger" onclick="storeDel('profile3',${jq(p.id)})">删除</button></div></div>`+apexHist(st.profile3,p.id,x=>x.text||"")).join("")||'<div class="empty">暂无</div>') + `</div>`
+ `<div class="card"><div class="alb-time">事件库 · 带时间锚 ${E3alb.length} 条（可演化合并）${apexAlb ? "（版本链）" : ""}</div>`
+ kindChips
+ (E3shown.slice().reverse().map(e=>ev3Card(e)).join("")||'<div class="empty">暂无</div>') + `</div>`
+ `<div class="card"><div class="alb-time">记录库 · 原文索引 ${R3alb.filter(r=>!r.legacy).length} 条（只追加不改写）${apexAlb ? "（版本链）" : ""}</div>`
+ (R3alb.filter(r=>!r.legacy).slice().reverse().map(r=>`<div class="alb-fact">· ${esc(r.gist||"")}${sourceBadge(r)}${(r.msg_from||r.msg_to)?` <span style="opacity:.6">（原文 ${esc(r.msg_from||"?")}→${esc(r.msg_to||"")}）</span>`:""}${(r.v||1)>1?` <span class="badge">v${r.v}</span>`:""}<div class="btnrow" style="margin-top:6px"><button class="btn ghost" onclick="storeForm('record3',${jq(r.id)})">编辑</button><button class="btn danger" onclick="storeDel('record3',${jq(r.id)})">作废</button></div></div>`+apexHist(st.record3,r.id,x=>x.gist||"")).join("")||'<div class="empty">暂无</div>') + `</div>`
+ factsHtml
: "")
+ `<div class="hint">记忆日记：聊天中自动抽取的点滴按时间倒序排列；置顶的是永久记忆，AI 永远优先记住。</div>`
+ diarySectionHTML("置顶记忆 · pinned-memories", "pin", pinned, evCard)
+ diarySectionHTML("自动记忆 · auto-memories", "clock", rest, evCard)
+ (st && st.long ? `<h2 class="sec">长远印象</h2><div class="card"><div class="alb-fact">${esc(st.long)}</div></div>` : "")
+ (!short.length && !(st && st.long) ? `<div class="empty"><span class="big">${icon("brain",44)}</span>还没有记忆<br><span style="font-size:calc(12px * var(--fs))">每 ${(getRpCfg().memCycle||10)} 条消息自动整理一次</span><br><button class="btn ghost" style="margin-top:10px" onclick="albumBack()">去聊天产生记忆</button></div>` : "")
+ `<div class="btnrow" style="margin-top:12px"><button class="btn" onclick="memoryNovel()">${icon("book-open")} 转成小说</button><button class="btn ghost" onclick="showNovel3()">${icon("scroll")} 分章小说 · 可改写</button></div>
<div style="height:40px"></div>`;
__albShownKey = __albKey;
__memPage = "album|" + __albKey;
if(__keepTop > 0){ window.scrollTo(0, __keepTop); view.scrollTop = __keepTop; }
else window.scrollTo(0, 0);
}
/* P1-8: Pin 达 30 条时软提示, 不禁止 */
function pinNudge(runId, name){
try{
const ms = RP_MEM.memStats(runId, name);
if(ms.pinned === ms.pinMax)
rpToast(`置顶记忆已达 ${ms.pinMax} 条, 建议整理不重要的置顶。\n（只是提醒, 不会禁止继续置顶）`);
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function albumDeleteContext(){
return {runId:ALBUM.runId, name:ALBUM.name, page:__memPage, generation:__albumGeneration,
snapshot:JSON.stringify(RP_MEM.get(ALBUM.runId, ALBUM.name))};
}
function albumDeleteCurrent(c){
return c.runId === ALBUM.runId && c.name === ALBUM.name && c.page === __memPage &&
c.generation === __albumGeneration && c.snapshot === JSON.stringify(RP_MEM.get(c.runId,c.name));
}
window.memPin = (id)=>{
const cur = RP_MEM.togglePin(ALBUM.runId, ALBUM.name, id);
if(cur) pinNudge(ALBUM.runId, ALBUM.name);
renderAlbum();
};
window.memDel = async (id)=>{
const c = albumDeleteContext();
if(!(await uiConfirm("删除记忆", "删除这条记忆？", "删除"))) return;
if(!albumDeleteCurrent(c)) return;
if(!RP_MEM.delItem(c.runId, c.name, id)){ rpToast("删除失败，未保存，请重试。"); return; }
renderAlbum();
};
/* v36: 自动记忆条目编辑（P0 事件簿"查看/编辑/删除"补齐编辑入口） */
window.memEditForm = (id)=>{
const runId = ALBUM.runId, nm = ALBUM.name;
__albScrollPos = Math.max(window.scrollY || 0, view.scrollTop || 0); /* 返回事件簿时恢复位置 */
__backAction = ()=>renderAlbum();
document.body.classList.remove("chatmode","immersive"); /* P2-1: 切页同时清 immersive, 不留残 */
const st = RP_MEM.get(runId, nm);
const m = ((st && st.short)||[]).find(x=>x.id==id);
if(!m){ rpToast("记忆不存在"); return; }
titleEl.innerHTML = icon("books")+" 编辑记忆"; subEl.textContent = nm;
view.innerHTML = `<button class="back" onclick="renderAlbum()">${icon("back")} 返回事件簿</button>
<div class="card">
<div class="field"><label>时间</label><input id="me_time" value="${esc(m.time||"")}" placeholder="如：三月初三"></div>
<div class="field"><label>事实${RP_AIFILL.btn("me_fact","关于"+nm+"的记忆事实","一句话，如：她在雨夜把伞给了你","角色"+nm+"；记忆原文：\\n"+(m.fact||""))}</label><textarea id="me_fact" rows="3" placeholder="这条记忆记录的事实">${esc(m.fact||"")}</textarea></div>
<div class="field"><label>此刻看法（可选）</label><input id="me_view" value="${esc(m.view||"")}" placeholder="她/你现在怎么看这件事"></div>
<div class="btnrow"><button class="btn" onclick="memEditSave(${jq(id)})">保存</button></div></div>`;
__memPage = "form";
window.scrollTo(0,0);
};
window.memEditSave = (id)=>{
const r = RP_MEM.editItem(ALBUM.runId, ALBUM.name, id, {
  fact: $("#me_fact").value, view: $("#me_view").value, time: $("#me_time").value});
if(!r.ok){ rpToast(r.err==="empty" ? "事实内容不能为空。" : "保存失败，请重试。"); return; }
renderAlbum();
};
/* Tier2 #10: 永久记忆切换 (Talkie "Select the event you want Talkie to remember permanently…")。
 * 达上限时用 Talkie 原文 toast。 */
window.toggleEventPerm = (id)=>{
const st = RP_MEM.get(ALBUM.runId, ALBUM.name) || {};
const apexW = (typeof RP_APEX !== "undefined") && RP_MEM.leanmemOn() && RP_APEX.on();
const latest = apexW ? RP_APEX.latestOf(st.event3) : ((st && st.event3) || []);
const hit = latest.filter(e=>e && String(e.id) === String(id))[0];
const r = RP_MEM.setEventPerm(ALBUM.runId, ALBUM.name, id, !(hit && hit.perm));
if(r === "limit") rpToast(RP_MEM.permLimitMsg());
renderAlbum();
};
/* 置顶事实切换 (2026-11-25): 与永久事件同制, 达上限提示 */
window.toggleFactPin = (id)=>{
const st = RP_MEM.get(ALBUM.runId, ALBUM.name) || {};
const gf = RP_MEM.getFacts(st);
const hit = gf.auto.concat(gf.manual).filter(f=>f && String(f.id) === String(id))[0];
const r = RP_MEM.setFactPin(ALBUM.runId, ALBUM.name, id, !(hit && hit.pin));
if(r === "limit") rpToast(RP_MEM.factPinLimitMsg());
renderAlbum();
};
/* Tier2 #19: 记忆快照失败 → 手动重试 (用摘要模型对最近消息跑一次分析) */
window.toggleMemPause = ()=>{
const pz = RP_MEM.collectPaused();
RP_MEM.setCollectPaused(!pz);
rpToast(!pz ? "已暂停记忆收集" : "已恢复记忆收集");
renderAlbum();
};
window.retryMemAnalyze = async ()=>{
const runId = ALBUM.runId, nm = ALBUM.name;
try{
const cfg = getCfg();
const h = getHistSafe(`nd_chat_${runId}_${nm}`);
if(!h.length){ rpToast("还没有聊天记录"); return; }
const card = RP.findCard(runId, nm) || {};
const hint = (((card.fields||{}).core_traits||"") + " " + ((card.fields||{}).speech_style||"")).trim();
await RP_MEM.maybeAnalyze(runId, nm, h, cfg,
function(c, ms, t){ return RP_NET.complete(c, ms, t); }, hint, true);
}catch(e){
/* P1 修复(polish/memory-qwen): 失败状态记回发起时的角色。原来用完成时刻的
 * ALBUM 活变量，重试期间换开另一角色会把"分析失败"贴到别人头上，
 * 发起者的真实状态反而丢失 */
try{ RP_MEM.setMemStatus(runId, nm, "fail"); }catch(e2){ console.warn('[fusheng]', e2 && e2.message || e2); }
}
/* P2 修复: 只在发起重试的事件簿仍在屏时才重渲，不劫持用户 */
if(__memPage === "album|" + runId + "|" + nm) renderAlbum();
};
window.memCopyCard = (id)=>{
const st = RP_MEM.get(ALBUM.runId, ALBUM.name);
const m = ((st && st.short)||[]).find(x=>x.id==id);
if(!m) return;
copyText(`📌 记忆快照 · ${ALBUM.name}\n时间：${m.time||"往事"}\n事实：${m.fact||""}${m.view?"\n此刻看法："+m.view:""}`);
rpToast("记忆卡片已复制");
};
/* ============ Facts 事实增改删 (第 4 项: 独立产品面, 自动区+手动区, 分类, 2000 字上限) ============ */
window.factForm = (fid)=>{
const runId = ALBUM.runId, nm = ALBUM.name;
__albScrollPos = Math.max(window.scrollY || 0, view.scrollTop || 0); /* 返回事件簿时恢复位置 */
__backAction = ()=>renderAlbum();
document.body.classList.remove("chatmode","immersive"); /* P2-1: 切页同时清 immersive, 不留残 */
const st = RP_MEM.get(runId, nm);
const gf = RP_MEM.getFacts(st);
const all = gf.auto.concat(gf.manual);
const f = (fid != null) ? all.find(x=>x.id==fid) : null;
titleEl.innerHTML = icon("books")+" "+(f?"编辑事实":"添加事实"); subEl.textContent = nm;
const cats = RP_MEM.FACT_CATS.map(c=>`<option value="${c}"${f&&f.cat===c?" selected":""}>${c}</option>`).join("");
view.innerHTML = `<button class="back" onclick="renderAlbum()">${icon("back")} 返回事件簿</button>
<div class="card"><div class="alb-time">Select fact category · 选择事实分类</div>
<div class="field"><label>分类</label><select id="f_cat">${cats}</select></div>
<div class="field"><label>事实内容${RP_AIFILL.btn("f_text","关于"+nm+"的事实","一句话事实，如：她左眉有一颗小痣；可从最近聊天里提炼","角色"+nm+"；最近对话：\n"+RP_AIFILL._recentChatCtx(8,"nd_chat_"+runId+"_"+nm))}</label><input id="f_text" value="${esc(f?(f.text||""):"")}" placeholder="如：她左眉有一颗小痣"></div>
<div class="hint">事实总字数上限 ${RP_MEM.FACTS_MAX_CHARS} 字，当前 ${RP_MEM.factsChars(st)} 字。</div>
<div class="btnrow"><button class="btn" onclick="factSave(${jq(fid==null?"null":fid)})">保存</button></div></div>`;
__memPage = "form";
window.scrollTo(0,0);
};
window.factSave = (fid)=>{
const runId = ALBUM.runId, nm = ALBUM.name;
const opt = {text: $("#f_text").value, cat: $("#f_cat").value};
const r = (fid==null) ? RP_MEM.addFact(runId, nm, opt) : RP_MEM.editFact(runId, nm, fid, opt);
if(!r.ok && r.err === "over"){
rpToast("事实总字数已达上限（"+RP_MEM.FACTS_MAX_CHARS+"字），请删除或缩短一条事实后再添加。\nYour Story and Facts exceeds allowed text limit, try removing or shortening another fact.");
return;
}
if(!r.ok){ rpToast("保存失败，请重试。\nFailed to save fact. Please try again."); return; }
rpToast("Fact saved successfully · 事实已保存");
renderAlbum();
};
window.factDel = async (fid)=>{
const c = albumDeleteContext();
if(!(await uiConfirm("删除事实", "确定删除这条事实吗？此操作不可撤销。", "删除"))) return;
if(!albumDeleteCurrent(c)) return;
if(!RP_MEM.delFact(c.runId, c.name, fid)){ rpToast("删除失败，未保存，请重试。"); return; }
renderAlbum();
};
/* 三库条目编辑/作废（2026-11-24）：画像稳定事实/事件/记录。编辑与作废都走
 * RP_MEM 的版本链追加，旧版留在历史版本里；记录库只作废、不真删。 */
window.eventSupersedeForm = (id)=>{
const st = RP_MEM.get(ALBUM.runId, ALBUM.name) || {};
const entries = (typeof RP_APEX !== "undefined" && RP_APEX.on()) ? RP_APEX.latestOf(st.event3 || []) : (st.event3 || []);
const candidates = entries.filter(e=>e && !e.void && String(e.id) !== String(id) && (e.supersededBy == null || e.supersededBy === ""));
if(!candidates.length){ rpToast("没有可用的替代事件，请先新增事件。"); return; }
__backAction = ()=>renderAlbum();
view.innerHTML = `<button class="back" onclick="renderAlbum()">返回事件簿</button><div class="card"><h2>替代旧条目</h2><div class="hint">请选择替代事件。旧条目会保留，但不再进入记忆与关系档案；可以恢复。</div><select id="event-replacement">${candidates.map((e,i)=>`<option value="${i}">${esc((e.topic||"")+" —— "+(e.state||""))}</option>`).join("")}</select><button class="btn" id="event-replacement-save">确认替代</button></div>`;
document.getElementById("event-replacement-save").onclick = ()=>{
const chosen = candidates[Number(document.getElementById("event-replacement").value)];
const r = RP_MEM.supersedeEvent(ALBUM.runId, ALBUM.name, id, chosen && chosen.id);
if(!r.ok){ rpToast(r.err === "save" ? "保存失败，未替代。" : "替代失败，请重新选择事件。"); return; }
renderAlbum();
};
};
window.eventRestore = (id)=>{
const r = RP_MEM.restoreEvent(ALBUM.runId, ALBUM.name, id);
if(!r.ok){ rpToast("恢复失败，未保存，请重试。"); return; }
renderAlbum();
};
window.storeForm = (store, id)=>{
const runId = ALBUM.runId, nm = ALBUM.name;
__albScrollPos = Math.max(window.scrollY || 0, view.scrollTop || 0); /* 返回事件簿时恢复位置 */
__backAction = ()=>renderAlbum();
document.body.classList.remove("chatmode","immersive");
const st = RP_MEM.get(runId, nm) || {};
const arr = (typeof RP_APEX !== "undefined" && RP_APEX.on()) ? RP_APEX.latestOf(st[store] || []) : (st[store] || []);
const e = arr.find(x=>x && x.id == id && !x.void);
if(!e){ rpToast("条目不存在"); return; }
const titles = {profile3: "编辑稳定事实", event3: "编辑事件", record3: "编辑记录"};
titleEl.innerHTML = icon("books")+" "+titles[store]; subEl.textContent = nm;
let fields = "";
if(store === "profile3")
  fields = `<div class="field"><label>内容</label><textarea id="sf_text" rows="3">${esc(e.text||"")}</textarea></div>`;
else if(store === "event3")
  fields = `<div class="field"><label>时间锚</label><input id="sf_anchor" value="${esc(e.t_anchor||"")}"></div>`
  + `<div class="field"><label>主题</label><input id="sf_topic" value="${esc(e.topic||"")}"></div>`
  + `<div class="field"><label>状态</label><textarea id="sf_state" rows="3">${esc(e.state||"")}</textarea></div>`;
else
  fields = `<div class="field"><label>记录</label><textarea id="sf_text" rows="3">${esc(e.gist||"")}</textarea></div>`;
view.innerHTML = `<button class="back" onclick="renderAlbum()">${icon("back")} 返回事件簿</button>
<div class="card">${fields}
<div class="btnrow"><button class="btn" onclick="storeSave('${store}',${jq(id)})">保存</button></div></div>`;
__memPage = "form";
window.scrollTo(0,0);
};
window.storeSave = (store, id)=>{
let opt;
if(store === "profile3") opt = {text: $("#sf_text").value};
else if(store === "record3") opt = {gist: $("#sf_text").value};
else opt = {topic: $("#sf_topic").value, state: $("#sf_state").value, t_anchor: $("#sf_anchor").value};
const r = RP_MEM.editStoreEntry(ALBUM.runId, ALBUM.name, store, id, opt);
if(!r.ok){ rpToast(r.err === "empty" ? "内容不能为空。" : "保存失败，请重试。"); return; }
renderAlbum();
};
window.storeDel = async (store, id)=>{
const c = albumDeleteContext();
if(!(await uiConfirm(store === "record3" ? "作废记录" : "删除记录", store === "record3" ? "作废这条记录？作废后不会再被想起，历史版本仍可查。" : "删除这条？当前列表移除，历史版本仍可查。", store === "record3" ? "作废" : "删除"))) return;
if(!albumDeleteCurrent(c)) return;
if(!RP_MEM.voidStoreEntry(c.runId, c.name, store, id)){ rpToast("删除失败，未保存，请重试。"); return; }
renderAlbum();
};
/* ============ 记忆转小说 (对标猫箱记忆转小说: 记忆事件 → 小说体阅读) ============ */
window.memoryNovel = ()=>{
const runId = ALBUM.runId, nm = ALBUM.name;
__albScrollPos = Math.max(window.scrollY || 0, view.scrollTop || 0); /* 返回事件簿时恢复位置 */
__backAction = ()=>renderAlbum();
document.body.classList.remove("chatmode","immersive"); /* P2-1: 切页同时清 immersive, 不留残 */
const st = RP_MEM.get(runId, nm);
titleEl.innerHTML = icon("book-open")+" 记忆小说"; subEl.textContent = nm + " · 由记忆整理成篇";
const cnNum = ["一","二","三","四","五","六","七","八","九","十"];
const cn = (i)=> i < 10 ? cnNum[i] : String(i+1);
/* P2: 小说风格模板（白话直叙/古风/戏剧化），选择后写入 AI 润色 prompt */
const nst = (typeof RP_APPEAR!=="undefined") ? RP_APPEAR.getNovelStyle() : "plain";
const chHead = (i, time)=> nst==="gufeng" ? `第${cn(i)}回 · ${esc(time||"往事")}`
  : nst==="drama" ? `场景${cn(i)} · ${esc(time||"往事")}`
  : `第${cn(i)}章 · ${esc(time||"往事")}`;
let body = "";
const short = (st && st.short) || [];
if(short.length){
body = short.map((m,i)=>
`<div class="nov-ch"><div class="nov-chh">${chHead(i, m.time)}</div>`
+ `<div class="nov-p">${esc(m.fact||"")}</div>`
+ (m.view?`<div class="nov-p nov-view">—— ${esc(m.view)}</div>`:"")
+ `</div>`).join("");
} else {
// 无记忆时退化为聊天记录对话体
const h = getHistSafe(`nd_chat_${runId}_${nm}`).slice(-30);
body = h.length ? h.map(m=>{
const who = m.role==="user" ? "我" : nm;
return `<div class="nov-p"><b>${esc(who)}</b>：${esc(m.content)}</div>`;
}).join("") : `<div class="empty">还没有内容可写</div>`;
}
view.innerHTML = `<button class="back" onclick="renderAlbum()">${icon("back")} 返回事件簿</button>
<div class="novel">
<div class="nov-title">${esc(nm)} 的记忆</div>
${st && st.mood && st.mood.state ? `<div class="nov-mood">题记 · ${esc(st.mood.state)}${st.mood.filter?" —— "+esc(st.mood.filter):""}</div>` : ""}
${body}
${st && st.long ? `<div class="nov-ch"><div class="nov-chh">尾声</div><div class="nov-p">${esc(st.long)}</div></div>` : ""}
</div>
<div class="btnrow" style="margin-top:12px"><button class="btn ghost" onclick="exportNovel()">${icon("upload")} 复制全文</button></div>
<div class="card" style="margin-top:12px"><div class="field"><label>小说风格（AI 润色用）</label>
<select id="novelStyle" onchange="RP_APPEAR.setNovelStyle(this.value);memoryNovel()">${(typeof RP_APPEAR!=="undefined"?RP_APPEAR.novelStyleKeys():["plain"]).map(k=>`<option value="${k}"${k===nst?" selected":""}>${RP_APPEAR.MEMNOVEL_STYLES[k].name} · ${RP_APPEAR.MEMNOVEL_STYLES[k].desc}</option>`).join("")}</select></div>
<div class="btnrow"><button class="btn" onclick="novelPolish()">${icon("edit")} AI 按此风格润色成篇</button></div>
<div class="hint">润色会把当前页面文字发给已配置的大模型，按所选风格重写一遍。</div></div>
<div style="height:40px"></div>`;
__memPage = "memnovel|" + runId + "|" + nm; /* P8: 专属令牌(原泛化 "form"), 供 novelPolish 完成时判定发起页仍在屏 */
window.scrollTo(0,0);
};
/* P2: AI 按风格模板润色记忆小说（风格写入 prompt） */
window.novelReplanConfirm = async ()=>{
if(await uiConfirm("重新规划", "重新规划会清空现有章节，继续？", "重新规划")) novelPlan(true);
};
window.novelDelConfirm = async ()=>{
if(await uiConfirm("删除小说", "删除这本小说？", "删除")){ RP_NOVEL.delNovel(novelChatId()); renderNovel3(); }
};
/* P7 修复(polish/memory-qwen): 无在途守卫——润色期间「润色」按钮仍在(.novel 外)，
 * 再点会把「AI 正在润色…」占位文本当素材发出去，原稿素材永久丢失+双请求竞态 */
let __npBusy = false;
window.novelPolish = async ()=>{
if(__npBusy){ rpToast("正在润色中，请稍候"); return; }
const el = document.querySelector(".novel");
if(!el || !el.innerText.trim()){ rpToast("没有可润色的内容"); return; }
const cfg = getCfg();
if(!cfg.base || !cfg.key){ llmNeedCfg("summary"); return; }
if(!(await uiConfirm("全文润色", "把全文发给大模型按所选风格润色一遍？", "润色"))) return;
if(__npBusy){ rpToast("正在润色中，请稍候"); return; }
__npBusy = true;
/* P8 修复(polish/memory-qwen): 捕获发起页令牌; 失败/空结果分支的 memoryNovel()
 * 只在令牌仍匹配(用户没离开)时才重渲, 不再把已返回聊天的用户劫持回小说页 */
const tok = __memPage;
const style = (typeof RP_APPEAR!=="undefined") ? RP_APPEAR.getNovelStyle() : "plain";
const styleName = (typeof RP_APPEAR!=="undefined") ? RP_APPEAR.MEMNOVEL_STYLES[style].name : "";
const material = el.innerText || "";
el.innerHTML = `<div class="empty">AI 正在以「${esc(styleName)}」风格润色…</div>`;
try{
const prompt = RP_APPEAR.novelStylePrompt(style, material);
const out = await RP_NET.complete({base:cfg.base, key:cfg.key, model:cfg.model},
[{role:"user", content: prompt}], 0.8);
if(out && out.trim()){
const paras = out.trim().split(/\n{2,}|\n/).filter(s=>s.trim());
el.innerHTML = paras.map(p=>`<div class="nov-p">${esc(p.trim())}</div>`).join("");
}else{
rpToast("润色失败，保留原文"); if(__memPage === tok) memoryNovel();
}
}catch(e){ rpToast("润色失败："+e.message); if(__memPage === tok) memoryNovel();
}finally{ __npBusy = false; }
};
window.exportNovel = ()=>{
const el = document.querySelector(".novel");
if(!el) return;
copyText(el.innerText);
rpToast("全文已复制");
};
/* ============ 记忆转小说 · 分章改写 (对标猫箱 novel/*: 生成->分章节->可改写) ============ */
/* 三步: 1 生成章节列表 -> 2 逐章改写正文(先概要后正文) -> 3 阅读 / 导出 TXT; 全本地存储 nd_novel_<chatId> */
let NOV = {runId: null, name: null};
window.showNovel3 = ()=>{
if(typeof RP_NOVEL === "undefined"){ rpToast("小说模块未加载"); return; }
NOV = {runId: ALBUM.runId, name: ALBUM.name};
__albScrollPos = Math.max(window.scrollY || 0, view.scrollTop || 0); /* 返回事件簿时恢复位置 */
renderNovel3();
};
function novelChatId(){
/* v37: 群聊/穿越会话的存储键是 nd_group_/nd_travchat_ 格式，硬拼 nd_chat_ 会让
 * "分章小说"对这两类会话永远读到空历史。当前会话匹配时直接复用 chatHistKey()。 */
try{
  if(typeof CHAT !== "undefined" && CHAT && CHAT.runId === NOV.runId && CHAT.name === NOV.name){
    return chatHistKey();
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
return `nd_chat_${NOV.runId}_${NOV.name}`;
}
function novelMaterial(){
const runId = NOV.runId, name = NOV.name;
let facts = "";
try{
const st = RP_MEM.get(runId, name);
facts = ((st && st.short) || []).slice(-20).map(m=>`· ${m.time || "往事"}: ${m.fact || ""}`).join("\n");
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
const h = getHistSafe(novelChatId()).slice(-40);
const hist = h.map(m=>`${m.role === "user" ? "我" : name}: ${m.content}`).join("\n");
let cal = "";
try{
/* B20 同名导入卡串味修复: foreshadow_cal 是纯《红楼梦》蒸馏产物, 非红楼世界
   不注入"故事大事记"(空 = buildMaterial 不拼该段, 不编造) */
if(typeof RP_FORE !== "undefined" && foreAvailableFor(runId, name)){
cal = RP_FORE.all().filter(e=>e.k !== "foreshadowing" && (e.c || []).indexOf(name) >= 0)
.slice(0, 40).map(e=>`第${e.ch}回: ${e.s}`).join("\n");
}
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
return RP_NOVEL.buildMaterial(facts, hist, cal);
}
function novelStatusBadge(ch){
if(ch.status === RP_NOVEL.ST_DONE) return `<span class="badge">已完成</span>`;
if(ch.status === RP_NOVEL.ST_WRITING) return `<span class="badge" style="background:#e3f0ff;color:#2b6cb0">生成中…</span>`;
return `<span class="badge" style="background:#f5e6c8;color:#8a6d2f">概要已出</span>`;
}
function renderNovel3(){
const __kp = __scrollKeepBegin("novel3|" + ((typeof NOV !== "undefined" && NOV && NOV.runId) || "") + "|" + ((typeof NOV !== "undefined" && NOV && NOV.name) || ""));
__backAction = ()=>renderAlbum();
document.body.classList.remove("chatmode","immersive"); /* P2-1: 切页同时清 immersive, 不留残 */
titleEl.innerHTML = icon("scroll") + " 小说工坊";
subEl.textContent = NOV.name + " · 生成→改写→导出";
const novel = RP_NOVEL.getNovel(novelChatId());
let body = "";
if(!novel){
body = `<div class="empty"><span class="big">${icon("scroll",44)}</span>还没有章节规划<br><span style="font-size:calc(12px * var(--fs))">AI 会按聊天记录与记忆事件, 先出章节列表 (标题+梗概), 再逐章扩写正文</span><br>
<button class="btn" style="margin-top:10px" onclick="novelPlan()">✨ 生成章节</button></div>`;
}else{
body = `<div class="card"><div class="name" style="font-size:calc(15px * var(--fs))">${esc(novel.title || "")}</div>
<div class="kv">${novel.chapters.length} 章 · ${novel.chapters.filter(c=>c.status===RP_NOVEL.ST_DONE).length} 章正文已完成</div></div>` +
novel.chapters.map((ch, i)=>`<div class="card">
<div class="row"><div><div class="name" style="font-size:calc(14px * var(--fs))">${/^第.{1,4}章/.test(ch.title||"") ? esc(ch.title) : `第${i + 1}章 · ${esc(ch.title)}`}</div>
<div class="kv">${esc(ch.overview || "")}</div></div>${novelStatusBadge(ch)}</div>
<div class="btnrow" style="margin-top:8px">
<button class="btn ghost" onclick="novelRewriteUI(${jq(i)})">✏️ ${ch.status===RP_NOVEL.ST_DONE?"再次改写":"生成正文"}</button>
${ch.status === RP_NOVEL.ST_DONE ? `<button class="btn ghost" onclick="novelRead()">📖 阅读</button>` : ""}
</div><div id="nrw_${i}"></div></div>`).join("") +
`<div class="btnrow" style="margin-top:12px">
<button class="btn ghost" onclick="novelReplanConfirm()">🔄 重新规划</button>
<button class="btn ghost" onclick="novelExportTxt()">${icon("download")} 导出 TXT</button>
<button class="btn danger ghost" onclick="novelDelConfirm()">删除</button>
</div>`;
}
view.innerHTML = `<button class="back" onclick="renderAlbum()">${icon("back")} 返回事件簿</button>
${body}<div style="height:40px"></div>`;
__memPage = "novel3|" + NOV.runId + "|" + NOV.name;
__scrollKeepEnd(__kp);
}
/* 第一步: 生成章节列表 */
window.novelPlan = async (force)=>{
if(typeof RP_NOVEL === "undefined") return;
const cfg = getCfg();
if(!cfg.key || !cfg.base){ llmNeedCfg("summary"); return; }
const mat = novelMaterial();
if(!mat.trim()){ rpToast("没有足够的聊天记录或记忆可写"); return; }
rpToast("正在规划章节…");
/* P3/P4 修复(polish/memory-qwen): await 前捕获发起时的存书键/角色名/页令牌。
 * 旧代码 await 后用活键 novelChatId()/活 NOV：用户切书后 A 书的规划会写进
 * B 书键(覆盖 B 的既有小说)，完成后还无条件 renderNovel3() 劫持页面 */
const cid = novelChatId(), who = NOV.name, tok = "novel3|" + NOV.runId + "|" + NOV.name;
try{
const chapters = await RP_NOVEL.planChapters(mat, who, cfg,
function(c, ms, t){ return RP_NET.complete(c, ms, t); });
RP_NOVEL.saveNovel(cid, RP_NOVEL.newNovelDoc(who, chapters));
rpToast(`已生成 ${chapters.length} 章`);
if(__memPage === tok) renderNovel3();
}catch(e){ rpToast("章节规划失败, 请重试"); console.warn('[fusheng] novelPlan:', e && e.message || e); }
};
/* 第二步: 单章改写 (章节名+概要+一句话指令 -> 重生成正文) */
window.novelRewriteUI = (i)=>{
const box = document.getElementById("nrw_" + i);
if(!box) return;
box.innerHTML = `<div class="field" style="margin-top:8px"><label>改写要求 (可空, 直接点生成=按概要扩写正文)</label>
<input id="nrw_in_${i}" placeholder="如: 写得更悬疑一点, 加一段雨夜对话"></div>
<div class="btnrow"><button class="btn" id="nrw_go_${i}" onclick="novelRewriteDo(${jq(i)})">🚀 生成本章正文</button></div>`;
const inp = document.getElementById("nrw_in_" + i);
if(inp) inp.focus();
};
window.novelRewriteDo = async (i)=>{
const cfg = getCfg();
if(!cfg.key || !cfg.base){ llmNeedCfg("summary"); return; }
/* P5/P6 修复(polish/memory-qwen): await 前捕获存书键与页令牌。旧代码三坑:
 * ①成功分支重新 getNovel() 拿到的是 await 前存的陈旧快照(writing/无正文)，
 * 把 rewriteChapter 原地改好的对象丢弃——不切书正文也永远存不上;
 * ②await 后用活键, 切书时正文落他书, `|| novel` 还在没书的他书键下凭空造书;
 * ③失败分支用活键回滚, 把他书的 writing 章节翻成 done。 */
const cid = novelChatId(), tok = "novel3|" + NOV.runId + "|" + NOV.name;
const novel = RP_NOVEL.getNovel(cid);
if(!novel || !novel.chapters[i]){ rpToast("章节不存在"); return; }
const inp = document.getElementById("nrw_in_" + i);
const instruction = inp ? inp.value.trim() : "";
novel.chapters[i].status = RP_NOVEL.ST_WRITING;
RP_NOVEL.saveNovel(cid, novel);
renderNovel3();
try{
await RP_NOVEL.rewriteChapter(novel, i, instruction, cfg,
function(c, ms, t){ return RP_NET.complete(c, ms, t); });
/* P9 修复(polish/memory-qwen): getNovel 每次从存储解析独立副本, 两章并发改写各持整本快照;
 * 整本 saveNovel 会把后完成者眼里的陈旧其他章写回去, 抹掉先完成章节的正文(lost update)。
 * 落盘前重取最新文档、只合并第 i 章(与失败回滚同模式); 取不到(被删)才退回整本直存 */
const cur3 = RP_NOVEL.getNovel(cid);
if(cur3 && Array.isArray(cur3.chapters) && cur3.chapters[i]) cur3.chapters[i] = novel.chapters[i];
RP_NOVEL.saveNovel(cid, cur3 || novel);
rpToast(`第 ${i + 1} 章正文已生成`);
}catch(e){
const nv3 = RP_NOVEL.getNovel(cid);
if(nv3 && nv3.chapters[i] && nv3.chapters[i].status === RP_NOVEL.ST_WRITING){
nv3.chapters[i].status = nv3.chapters[i].content ? RP_NOVEL.ST_DONE : RP_NOVEL.ST_PLANNED;
RP_NOVEL.saveNovel(cid, nv3);
}
rpToast("本章生成失败, 请重试"); console.warn('[fusheng] novelRewrite:', e && e.message || e);
}
if(__memPage === tok) renderNovel3();
};
/* 第三步: 阅读 */
window.novelRead = ()=>{
__backAction = ()=>renderNovel3();
document.body.classList.remove("chatmode","immersive"); /* P2-1: 切页同时清 immersive, 不留残 */
const novel = RP_NOVEL.getNovel(novelChatId());
if(!novel){ renderNovel3(); return; }
titleEl.innerHTML = icon("book-open") + " " + esc(novel.title || "小说");
subEl.textContent = NOV.name;
const cnNum = ["一","二","三","四","五","六","七","八","九","十"];
view.innerHTML = `<button class="back" onclick="renderNovel3()">${icon("back")} 返回工坊</button>
<div class="novel"><div class="nov-title">${esc(novel.title || "")}</div>` +
novel.chapters.map((ch, i)=>{
const cn = i < 10 ? cnNum[i] : String(i + 1);
const paras = String(ch.content || "(本章正文尚未生成)").split(/\n{2,}|\n/).filter(s=>s.trim());
return `<div class="nov-ch"><div class="nov-chh">第${cn}章 · ${esc(ch.title)}</div>` +
paras.map(p=>`<div class="nov-p">${esc(p.trim())}</div>`).join("") + `</div>`;
}).join("") + `</div>
<div class="btnrow" style="margin-top:12px"><button class="btn ghost" onclick="novelExportTxt()">${icon("download")} 导出 TXT</button></div>
<div style="height:40px"></div>`;
__memPage = "form";
window.scrollTo(0,0);
};
/* 第三步: 导出 TXT (纯文本, EPUB 不做) */
window.novelExportTxt = ()=>{
const novel = RP_NOVEL.getNovel(novelChatId());
if(!novel){ rpToast("还没有小说可导出"); return; }
downloadTxt(`${novel.title || "小说"}.txt`, RP_NOVEL.exportTxt(novel));
rpToast("已导出 TXT");
};
