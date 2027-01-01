/* 浮生 · app 分段 07：群聊 + 群聊角色关系编辑器
 * v41 从 app.js 原样迁出（原 app.js 第 1903–2095 行，代码未改动）。经典脚本：顶层 function 仍是全局，
 * 顶层 const/let 进共享的全局词法作用域（其它脚本可按裸名访问，但不挂 window）。
 * 加载顺序见 index.html：js/app_*.js 按编号紧挨在 app.js 之前，顺序即原 app.js 内的先后。 */
/* 历史读取守卫：冷启动时先等 warmCache 把 IDB/文件层镜像补进来，再决定是否报错。
 * 只对 HIST_NOT_WARMED 重试；解析损坏、配额和其它存储错误不重试，也不允许调用方继续写空历史。 */
function chatHistErrorKind(e){
  const msg = String(e && e.message || e || "");
  if(msg === "HIST_NOT_WARMED") return "warmup";
  if(msg === "HIST_PARSE_FAIL" || (typeof SyntaxError !== "undefined" && e instanceof SyntaxError)) return "parse";
  if((typeof isQuotaErr === "function" && isQuotaErr(e)) || /quota|存储空间不足/i.test(msg)) return "quota";
  return "unknown";
}
function chatHistReadErrorText(e){
  const kind = chatHistErrorKind(e);
  const detail = kind === "parse" ? "历史数据格式损坏，JSON 解析失败"
    : kind === "quota" ? "存储空间不足"
    : kind === "warmup" ? "存储预热超时"
    : "存储读取异常";
  return `⚠️ 聊天记录读取失败（${detail}），未做任何写入。历史数据仍在。`;
}
async function readChatHistWithWarmup(k, opts){
  opts = opts || {};
  const maxWait = Number.isFinite(opts.maxWait) ? Math.max(0, opts.maxWait) : 2500;
  const interval = Number.isFinite(opts.interval) ? Math.max(10, opts.interval) : 80;
  const deadline = Date.now() + maxWait;
  let lastErr = null;
  while(true){
    try{ return {ok:true, history:getHist(k)}; }
    catch(e){
      lastErr = e;
      if(chatHistErrorKind(e) !== "warmup") return {ok:false, kind:chatHistErrorKind(e), error:e};
    }
    const remain = deadline - Date.now();
    if(remain <= 0) return {ok:false, kind:"warmup", error:lastErr};
    try{
      const root = (typeof window !== "undefined") ? window : globalThis;
      if(!root.__rpWarmCachePromise && typeof RP_STORE !== "undefined" && RP_STORE && typeof RP_STORE.warmCache === "function"){
        root.__rpWarmCachePromise = Promise.resolve(RP_STORE.warmCache()).catch(()=>null);
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    await new Promise(resolve=>setTimeout(resolve, Math.min(interval, remain)));
  }
}

/* ================= 群聊 ================= */
async function showGroupChat(cfg){
/* 2026-12-13 底栏串页修复：await 期间导航变了就放弃本次渲染（同 showChat）。 */
const __navAt = (typeof __navToken === "function") ? __navToken() : 0;
const __navGone = ()=> (typeof __navStale === "function") && __navStale(__navAt);
/* 群成员可能跨 run：开群前确保全量 run 数据就绪（失败有兜底，不阻断） */
try{ await RP_LAZY.ensureAllRuns(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(__navGone()) return;
  var visitingGroup = typeof ND_CLASSICS !== "undefined" && (CHAT.members || []).some(function(n){ return !!ND_CLASSICS.visitorFor(CHAT.runId, n); });
  if(visitingGroup){
    CHAT.worldRunId = CHAT.runId;
    try{ await RP_LAZY.ensureGroup("distill"); }catch(e){ rpToast("串门角色加载失败，请重试"); return; }
    if(__navGone()) return;
  }
  /* 蒸馏目标 run 是合成数据，重进页面时从目标包重建，不读取访客包世界。 */
  if(visitingGroup && CHAT.runId.indexOf("distill_") === 0){
    var pkgId = CHAT.runId.slice(8), pkg = DISTILL_PACKAGE.getPackage(pkgId);
    if(!pkg){ rpToast("目标书已失效，请从收录架重新选择"); return; }
    var wb = DISTILL_PACKAGE.getData(pkgId, "worldbook") || [];
    var lore = Array.isArray(wb) ? wb : (typeof DISTILL_WORLDBOOK !== "undefined" ? DISTILL_WORLDBOOK.toLorebook(wb) : []);
    window.__DATA__.runs[CHAT.runId] = {run_id:CHAT.runId, novel:pkg.novel, profiles:pkg.characters || [], worldbook:lore,
      relations:DISTILL_PACKAGE.getData(pkgId, "relations") || []};
  }
__backAction = ()=>exitChat();
try{ if(CHAT.runId) loadWorldcard(CHAT.runId); }catch(e){ console.warn('[fusheng]', e && e.message || e); } /* 世界卡预热，fire-and-forget */
const ms = CHAT.members;
const k = chatHistKey();
const gkey = ms.slice().sort().join("_");
const hostState = (typeof RP_GROUP_HOST !== "undefined") ? RP_GROUP_HOST.ensure(k, CHAT.runId, ms) : null;
if(hostState && hostState.ok === false){ rpToast('主持状态读取或初始化失败，请重试'); return; }
/* 默认保留手动主持；按群持久化导演模式，不在进页时强制覆盖用户选择。 */
let hostEnabled = !!hostState;
try{ hostEnabled = hostEnabled && localStorage.getItem("nd_group_host_" + CHAT.runId + "_" + gkey) !== "0"; }catch(e){}
CHAT.hostEnabled = hostEnabled; CHAT.hostState = hostState;
/* v13：登记到书包索引，下课后复盘能找到这个群（历史搬去 IDB 后也能找）。 */
try{ if(typeof ND_STUDY !== "undefined" && typeof ND_STUDY.registerGroupChat === "function") ND_STUDY.registerGroupChat(CHAT.runId, ms); }
catch(e){ console.warn('[fusheng]', e && e.message || e); }
const gorder = RP_GROUP.getOrder(CHAT.runId, gkey);
const stack = ms.slice(0,4).map(n=>avatarHTML(CHAT.runId, n, "sm stacka")).join("");
await warmFonts(); /* 先把字体等回来再画历史，避免整页换字重排闪烁 */
if(__navGone()) return;
await warmWallpaper(); await warmGlobalWall(); await warmChatMedia(); /* 先读用户壁纸与本聊天图片，避免连环 pop-in */
if(__navGone()){ try{ if(NAV !== "chat") document.body.classList.remove("chatmode"); }catch(e){ console.warn('[fusheng]', e && e.message || e); } return; }
view.innerHTML = `
${chatBgHTML()}
<div class="chathead" id="chathead">
<button class="backbtn" onclick="exitChat()">‹</button>
<div class="stack">${stack}</div>
<div class="cname">${esc(visitingGroup ? "串门群聊" : "群聊")} · ${ms.length} 人<span class="aimark">AI</span><small>${esc(ms.join("、"))}</small> <span id="group_host_status" class="aimark">${CHAT.hostEnabled ? "手动控场" : "导演群聊"}</span> <span id="chapter_hbadge" style="display:none;font-size:calc(11px * var(--fs));color:var(--gold);border:1px solid var(--line-soft);border-radius:999px;padding:1px 8px;cursor:pointer" onclick="chapterPicker()"></span></div>
<button class="menubtn" onclick="toggleChatSearch()" title="搜索聊天记录">${icon("search")}</button>
<button class="menubtn" onclick="toggleDrawer(true)" title="菜单">${icon("menu")}</button>
</div>
<div class="chatwrap">
<div id="ctxbar"></div>
<div id="chatsearch"></div>
<div id="chatlog"></div>
<div id="scenbar" class="scenbar"></div>
<div class="chatbar">${chatbarInner(STREAMING)}</div>
</div>
<div class="scrim" id="scrim" onclick="toggleDrawer(false)"></div>
<div class="drawer" id="drawer">
<div class="dgrid"><button class="dtile" onclick="toggleDrawer(false);openSaves()"><span class="dtile-ic" aria-hidden="true">${icon("save",20)}</span><span class="dtile-lb">平行存档</span></button><button class="dtile" onclick="toggleDrawer(false);wallpaperEditor()"><span class="dtile-ic" aria-hidden="true">${icon("image",20)}</span><span class="dtile-lb">聊天壁纸</span></button><button class="dtile" onclick="toggleDrawer(false);plotEditor()"><span class="dtile-ic" aria-hidden="true">${icon("book-open",20)}</span><span class="dtile-lb">剧情线</span></button><button class="dtile" onclick="toggleDrawer(false);showBagQuest()"><span class="dtile-ic" aria-hidden="true">${icon("bookmark",20)}</span><span class="dtile-lb">行囊任务</span></button><button class="dtile" onclick="toggleDrawer(false);loreEditor('${jq(CHAT.runId)}','chat')"><span class="dtile-ic" aria-hidden="true">${icon("books",20)}</span><span class="dtile-lb">世界书</span></button></div>
<h3>群聊模式</h3>
<button class="ditem" onclick="toggleGroupHostMode()">${CHAT.hostEnabled ? "切换为导演群聊" : "切换为手动主持"}</button>
<div class="hint" style="margin:0 0 6px">手动主持一次只生成一位；导演群聊启用导演调度与配角，按发言顺序生成本轮角色。切换不改聊天历史。</div>
<h3>主持控场</h3>
<div class="hint" style="margin:0 0 6px">一次只生成一位角色。点名字指定下一位；不点名时按发言欲自动举手一位（禁言者不举手，@谁谁优先）。停止会取消在飞生成，恢复不会自动续话。</div>
<div class="btnrow" style="margin-bottom:8px"><button class="btn ghost" onclick="stopGroupHost()">⏹ 停止</button><button class="btn ghost" onclick="resumeGroupHost()">▶ 恢复</button></div>
<h3>发言顺序</h3>
<div class="povrow" style="margin-bottom:6px">
<button class="povchip ${gorder==="natural"?"on":""}" onclick="setGroupOrder('natural')">${icon("dice")} 自然发言</button>
<button class="povchip ${gorder==="list"?"on":""}" onclick="setGroupOrder('list')">${icon("repeat")} 按序轮流</button>
</div>
<div class="hint" style="margin:0 0 4px">自然：没点名时按发言欲随机举手一位（文本里 @谁、谁优先）；按序轮流：轮到名单下一位。点名指定的人永远优先于举手。</div>
<h3>群聊成员 · 点名字定下一个人说</h3>
${ms.map(n=>{const tv=RP_GROUP.getTalk(CHAT.runId,n);
const muted = RP_GROUP.isMuted(CHAT.runId, n);
return `<div class="gmember"><button class="whoami ${CHAT.forcedSpeaker===n?"active":""}" onclick="forceSpeaker('${jq(n)}')">
${avatarHTML(CHAT.runId, n, "sm")}
<div><div class="name">${esc(n)}${esc(muted ? " · 已禁言" : (CHAT.forcedSpeaker===n ? " · 下一个说" : ""))}</div></div>
</button><div class="talkrow"><span>发言欲</span><input type="range" min="0" max="100" step="5" value="${tv}" oninput="setTalkVal('${jq(n)}',this.value)"><b>${tv}</b><button class="btn ghost" onclick="toggleMute('${jq(n)}')">${esc(muted ? "🔇 解禁" : "🔊 禁言")}</button></div></div>`;}).join("")}
<h3>角色关系 · 注入群聊 prompt</h3>
<div id="grelbox"></div>
<h3>叙事视角</h3>
${povChipsHTML()}
<h3>聊天</h3>
<div id="chat_model_slot"></div>
<button class="ditem" onclick="stopGroupHost()">${icon("stop")} 停止主持生成</button>
<button class="ditem" onclick="resumeGroupHost()">${icon("play")} 恢复手动主持（不会自动发言）</button>
<button class="ditem" onclick="toggleDrawer(false);openAssistant()">${icon("asst-logo")} ${(typeof asstCurName === "function") ? esc(asstCurName()) : "浮生小助手"}</button>
<button class="ditem" onclick="toggleDrawer(false);showATasks()">${icon("chart")} 分析任务</button>
${chapterEntryHTML(false)}
<button class="ditem" onclick="toggleDrawer(false);personaEditor(null,'chat')">${icon("user")} 我的人设（全局）</button>
${foreEntryHTML()}
<button class="ditem danger" onclick="toggleDrawer(false);clearChat()">${icon("trash")} 清空聊天记录</button>
${drawerAdvHTML(`<button class="ditem" onclick="toggleDrawer(false);exportChat()">${icon("copy")} 复制聊天记录</button>
<button class="ditem" onclick="toggleDrawer(false);exportChatTxt()">${icon("download")} 导出聊天 TXT</button>
<button class="ditem" onclick="toggleDrawer(false);exportChatJsonl()">${icon("download")} 导出 ST JSONL</button>
<button class="ditem" onclick="toggleDrawer(false);regexEditor('${jq(CHAT.runId)}',null,'chat')">${icon("type")} 正则替换</button>
<button class="ditem" onclick="toggleDrawer(false);showSystem()">${icon("settings")} 人设 prompt 预览</button>`)}
<h3>设置</h3>
<button class="ditem" onclick="exitChatTo('settings')">${icon("settings")} 大模型与 RP 设置</button>
</div>
${!cfg.key?`<div class="hint" style="margin:10px 14px">还没设置对话模型，去「我的 · 设置」补好地址、Key 和模型，聊天才能用。Key 只存在你手机上。</div>`:""}`;
/* 接话开关 chip (2026-12-15): 直接插到「发言顺序」说明后 (走 DOM, 不给模板加插值) */
try{
  const hrHint = Array.from(document.querySelectorAll('#drawer .hint')).find(e => (e.textContent||'').indexOf('自然：没点名时') >= 0);
  if(hrHint){
    let hrOn = true;
    try{ hrOn = localStorage.getItem('nd_ghandraise_' + CHAT.runId + '_' + gkey) !== '0'; }catch(e){}
    const chip = document.createElement('div');
    chip.className = 'povrow'; chip.style.margin = '4px 0';
    const btn = document.createElement('button');
    btn.className = 'povchip' + (hrOn ? ' on' : '');
    btn.textContent = '接话：' + (hrOn ? '开' : '关');
    btn.onclick = function(){ window.toggleGroupHandRaise(); };
    chip.appendChild(btn);
    const hint2 = document.createElement('div');
    hint2.className = 'hint'; hint2.style.margin = '0 0 4px';
    hint2.textContent = '接话：每个角色按自己的发言欲掷一次，中了就接上一位的话；一轮对话最多自动接 2 次，发言欲 0 永不举手。';
    hrHint.parentNode.insertBefore(hint2, hrHint.nextSibling);
    hrHint.parentNode.insertBefore(chip, hrHint.nextSibling);
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
mountChatModelEntry();
attachHeadHide(); /* 先定栏位显隐再渲染，免进场滚动被钳走（同单聊） */
renderScenChips();
renderChat(true); /* 首屏新 #chatlog 必在底部：显式 forceBottom，免同步布局 */
const _hostStatus = document.getElementById("group_host_status");
if(_hostStatus && CHAT.hostEnabled && hostState && hostState.scheduler && hostState.scheduler.phase === "PAUSED") _hostStatus.textContent = "已停止";
renderGRelBox();
paintChatBg();
updateChapterBadge();
/* 浮生暖系: soul 多智能体群聊时用暖系底 */
try{
  var _soulOn = (typeof RP_SOUL_ORCH !== "undefined") &&
    RP_SOUL_ORCH.shouldUseSoulMode(CHAT.runId, CHAT.members, soulChatId());
  var _v = document.getElementById("view");
  if(_v) _v.classList.toggle("soulwarm", !!_soulOn);
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* P0-2/P0-3: 读失败≠空历史；先等冷启动预热，超时后才显示错误并早退。 */
const __ghRead = await readChatHistWithWarmup(k);
const __gh0 = __ghRead.ok ? __ghRead.history : null;
if(!__ghRead.ok){
const _glog = document.getElementById("chatlog");
if(_glog) _glog.innerHTML = `<div class="msg"><div class="msgcol"><div class="bubble">${chatHistReadErrorText(__ghRead.error)}</div></div></div>`;
return;
}
if(!__gh0.length && !CHAT.hostEnabled){
const sp = ms[Math.floor(Math.random()*ms.length)];
const run = ((window.__DATA__||{}).runs||{})[CHAT.runId] || {};
const _grcfg = getRpCfg();
RP.greeting(CHAT.runId, sp, cfg, run.novel, {budget:{maxContext:_grcfg.maxContext, response:_grcfg.respTokens, preset:_grcfg.preset, stPreset:resolveStPreset()}}).then(g=>{
let _gh2 = null;
if(__navGone()) return;
try{ _gh2 = getHist(k); }catch(e){ return; }
if(_gh2.length) return;
saveHist(k, [{mid:(typeof nextMsgId==="function"?nextMsgId():"m"+Date.now().toString(36)), role:"assistant", speaker:sp, content:g, ts:Date.now()}]); renderChat();
try{ if(typeof window.autoSceneImgsAfterSend==="function"){ const _oh=getHistSafe(k); window.autoSceneImgsAfterSend(k, _oh, _oh.length-1, {opening:true, force:true}); } }catch(e){ console.warn('[fusheng]', e && e.message || e); }
});
}
}
window.toggleGroupHostMode = ()=>{
  if(typeof STREAMING !== "undefined" && STREAMING){ rpToast("请先停止生成再切换群聊模式"); return; }
  const next = CHAT.hostEnabled === false;
  if(next && typeof RP_GROUP_HOST === "undefined"){ rpToast("主持模块未加载，请重试"); return; }
  const gk = (CHAT.members || []).slice().sort().join("_");
  try{ localStorage.setItem("nd_group_host_" + CHAT.runId + "_" + gk, next ? "1" : "0"); }
  catch(e){ rpToast("群聊模式保存失败，请重试"); return; }
  CHAT.hostEnabled = next; CHAT.forcedSpeaker = null;
  if(typeof RP_GROUP_HOST !== "undefined" && typeof RP_GROUP_HOST.clearNext === "function")
    CHAT.hostState = RP_GROUP_HOST.clearNext(chatHistKey());
  window.__autoGroup = {on:false, left:0};
  window.__hostAutoPick = null;
  rpToast(next ? "已切换为手动主持" : "已切换为导演群聊");
  toggleDrawer(false); showChat();
};
window.forceSpeaker = (n)=>{
  if(CHAT.hostEnabled !== false && typeof RP_GROUP_HOST !== "undefined"){
    const same = CHAT.forcedSpeaker === n || (CHAT.hostState && CHAT.hostState.nextSpeaker === "cast:" + n);
    const r = same ? {ok:true, state:RP_GROUP_HOST.clearNext(chatHistKey())}
      : RP_GROUP_HOST.setNext(chatHistKey(), CHAT.runId, CHAT.members, n);
    if(!r.ok){ rpToast("这位角色当前不能发言（可能已禁言或离场）"); return; }
    CHAT.hostState = r.state;
    CHAT.forcedSpeaker = same ? null : n;
  }else CHAT.forcedSpeaker = (CHAT.forcedSpeaker===n) ? null : n;
  rpToast(CHAT.forcedSpeaker ? ("已点名 " + n + "，下一次只生成 TA") : "已取消点名");
  toggleDrawer(false); showChat();
};
window.setGroupOrder = (v)=>{
const gk = (CHAT.members||[]).slice().sort().join("_");
if(!RP_GROUP.setOrder(CHAT.runId, gk, v)){ rpToast("群聊排序保存失败"); return; }
toggleDrawer(false); showChat();
};
window.toggleMute = (n)=>{
const on = !RP_GROUP.isMuted(CHAT.runId, n);
if(!RP_GROUP.setMuted(CHAT.runId, n, on)){ rpToast("禁言设置保存失败"); return; }
rpToast(on ? ("已禁言 " + n + "（点头像指定可临时让 TA 说）") : ("已解禁 " + n));
showChat();
};
window.toggleAutoGroup = ()=>{ rpToast("不点名时角色会自动举手一位；点名字可指定下一位说"); };
window.toggleGroupHandRaise = ()=>{
  try{
    const gk=(CHAT.members||[]).slice().sort().join("_");
    const kk="nd_ghandraise_"+CHAT.runId+"_"+gk;
    const on=localStorage.getItem(kk)==="0"; /* 当前关 → 切成开 */
    localStorage.setItem(kk, on?"1":"0");
    rpToast(on?"已开启接话：回完后别的角色可能接上一位的话":"已关闭接话");
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  toggleDrawer(false); showChat();
};
window.stopGroupHost = ()=>{
  if(typeof RP_GROUP_HOST === "undefined") return;
  try{ abortStreaming(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  window.__autoGroup = {on:false, left:0};
  const stopped = RP_GROUP_HOST.stop(chatHistKey(), '用户停止');
  if(stopped.ok === false){ rpToast('已取消本次生成，但暂停状态未保存'); return; }
  CHAT.hostState = stopped;
  rpToast("主持生成已停止；点击恢复后不会自动发言");
  toggleDrawer(false); showChat();
};
window.resumeGroupHost = ()=>{
  if(typeof RP_GROUP_HOST === "undefined") return;
  const resumed = RP_GROUP_HOST.resume(chatHistKey());
  if(resumed.ok === false){ rpToast('恢复主持失败，请重试'); return; }
  CHAT.hostState = resumed;
  rpToast("已恢复手动主持，请点名一人后发送");
  toggleDrawer(false); showChat();
};
window.setTalkVal = (n, v)=>{
RP_GROUP.setTalk(CHAT.runId, n, v);
const b = (typeof event !== "undefined" && event && event.target) ? event.target.parentElement.querySelector("b") : null;
if(b) b.textContent = v;
};
/* ============ Tier3-22: 群聊抽屉里的角色关系编辑器 ============ */
function renderGRelBox(){
const box = document.getElementById("grelbox"); if(!box) return;
if(typeof RP_GROUP==="undefined" || CHAT.mode!=="group"){ box.innerHTML=""; return; }
const gkey = (CHAT.members||[]).slice().sort().join("_");
const rels = RP_GROUP.getRels(CHAT.runId, gkey);
const ms = CHAT.members||[];
const opt = (sel)=> ms.map(n=>`<option value="${esc(n)}"${n===sel?" selected":""}>${esc(n)}</option>`).join("");
box.innerHTML = (rels.length
? rels.map((r,i)=>`<div class="grelrow"><span>${esc(r.a)} 是 ${esc(r.b)} 的 ${esc(r.rel)}</span><button class="btn ghost" onclick="gRelDel(${jq(i)})">删</button></div>`).join("")
/* B8: 导入卡群聊没有 run, 也就不存在"蒸馏出的静态人物关系"可继承。
   这时候编辑器不假装有关系表可读, 老实说明: 关系得自己写, 写什么就是什么, AI 不补。 */
: `<div class="hint" style="margin:0 0 6px">${CHAT.runId === "imported"
? "导入卡之间没有共用的静态人物关系。这里写什么就是什么，会注入每轮群聊 prompt，AI 不会替你补。"
: '还没设定关系，如"林黛玉是贾宝玉的表妹"，会注入每轮群聊 prompt。'}</div>`)
 + `<div class="greladd"><select id="grel_a">${opt(ms[0])}</select><span>是</span><select id="grel_b">${opt(ms[1]||ms[0])}</select><span>的</span><input id="grel_r" placeholder="表妹/师徒…"><button class="btn" onclick="gRelAdd()">＋</button></div>`;
}
window.gRelAdd = ()=>{
const a = ($("#grel_a")||{}).value, b = ($("#grel_b")||{}).value, r = (($("#grel_r")||{}).value||"").trim();
if(!a || !b || !r){ rpToast("把 A / B / 关系都填上"); return; }
const gkey = (CHAT.members||[]).slice().sort().join("_");
if(!RP_GROUP.addRel(CHAT.runId, gkey, a, b, r)){ rpToast("群关系保存失败，原记录未修改"); return; }
renderGRelBox();
};
window.gRelDel = (i)=>{
const gkey = (CHAT.members||[]).slice().sort().join("_");
if(!RP_GROUP.delRel(CHAT.runId, gkey, i)){ rpToast("群关系删除失败，原记录未修改"); return; }
renderGRelBox();
};
function showChatPicker(){
/* 页签收口：选择页不是书籍页，无论从哪条路径直达（退出聊天/返回键/成就页返回），
 * 书籍 #tabs 都不许残留——openRun 显示它时加的可见状态只能由书籍页自己管 */
tabs.classList.add("hidden");
/* allChars() 要全量 run 的角色列表：数据未齐先拉齐再渲染 */
if(guardAllRuns(function(){ showChatPicker(); })) return;
/* 页内重渲（选标签 / 换一批）保持滚动位置；首次进入或切页后归零 */
const __kp = __scrollKeepBegin("picker");
__backAction = null;
document.body.classList.remove("chatmode","immersive"); /* P2-1: 切页同时清 immersive, 不留残 */
titleEl.textContent = "选个角色开聊";
subEl.textContent = "";
const cs = allChars();
/* 未配 API Key 时的瘦横幅（跳过新手引导的用户在这里被接住） */
let keyBanner = "";
try{ if(!(getCfg().key)) keyBanner = `<div class="apibanner" onclick="setNav('settings','api')"><span>${icon("settings",15)} 还没配置 API Key，配好才能开始聊天</span><span class="ab-go">去设置 ›</span></div>`; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(!cs.length){
view.innerHTML = `<div class="empty"><span class="big">${icon("masks",44)}</span>还没有角色<br><span style="font-size:calc(12px * var(--fs))">去「创作 · 写卡」创建你的第一个角色</span><br><button class="btn" style="margin-top:10px" onclick="setNav('writer')">去写卡</button></div>`;
return;
}
/* P1 多轨道发现：最近玩过 / 我的收藏 / 换一批看看（横滑轨道，本地计算） */
const recent = recentPlayed(cs, 8);
let favs = [];
try{ favs = cs.filter(c=>{ try{ return RP_STATS.get(c.runId, c.name).fav; }catch(e){ return false; } }); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
const shuffled = shuffle(cs.slice()).slice(0, 8);
/* P1 分类 chips 带数量：按标签过滤全部角色 */
const counts = tagCountsOf(cs);
let active = window.PICKER_TAG || "";
/* 标签数量变化可能把旧选择挤出前十二名；不可保留不可见的过滤条件。 */
if(active && !counts.some(x=>x.tag === active)){
active = "";
window.PICKER_TAG = "";
}
const list = active ? cs.filter(c=>charTagsOf(c.runId, c.name).indexOf(active) >= 0) : cs;
/* B8: 导入卡组队入口。蒸馏 run 的群聊在 run 人物页里(发起群聊按钮), 导入卡没有 run,
   入口只能落在这个选人页 —— allChars() 里 runId==="imported" 的卡 ≥2 张才显示。 */
const _impCnt = (allChars() || []).filter(c => c.runId === "imported").length;
const groupEntry = _impCnt >= 2
  ? `<div class="btnrow" style="margin-bottom:10px"><button class="btn ghost" onclick="importedGroupPicker()">${icon("users")} 与其它导入卡组队 · ${_impCnt} 张</button></div>`
  : (_impCnt === 1 ? `<div class="hint hint-tight" style="margin:0 0 10px">导入卡还不满 2 张，暂时组不了群（再导入 1 张就能开）。</div>` : "");
view.innerHTML = keyBanner + dailyStripHTML() + groupEntry +
(recent.length ? railHTML(`${icon("clock",15)} 最近玩过`, recent) : "")
+ (favs.length ? railHTML(`${icon("star",15)} 我的收藏`, favs) : "")
+ albumRailHTML()
+ railHTML(`${icon("dice",15)} 换一批看看 <button class="btn ghost sm" style="margin-left:4px" onclick="event.stopPropagation();showChatPicker()">↻</button>`, shuffled)
+ `<div class="pickdivider" aria-hidden="true"></div>`
+ chipsHTML(counts, active, cs.length)
+ `<h2 class="sec">全部角色 · ${list.length}</h2>`
+ (list.length ? `<div class="chargrid">` + list.map(c=>{
/* 游玩统计：卡片上显示开局次数与平均轮数（纯本地，RP_STATS） */
let _sum = charSumFor(c.runId,c.name)||"点我直接开聊";
let _stat = "";
try{
if(typeof RP_STATS !== "undefined"){
const _st = RP_STATS.get(c.runId, c.name);
if(_st.s > 0) _stat = "开局" + _st.s + "次 · 平均" + RP_STATS.avgTurns(_st).toFixed(0) + "轮/局";
}
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
return charCardHTML({name:c.name, tag:c.novel, img:charImg(c.novel, c.name), sum:_sum, stat:_stat,
oncard:`chatWith('${jq(c.runId)}','${jq(c.name)}')`,
ops:`<button class="go" onclick="event.stopPropagation();chatWith('${jq(c.runId)}','${jq(c.name)}')">开聊</button>`
+`<button onclick="event.stopPropagation();charDetail('${jq(c.runId)}','${jq(c.name)}','picker')">详情</button>`});
}).join("") + `</div>` : `<div class="empty">这个标签下还没有角色<br><button class="btn ghost sm" style="margin-top:8px" onclick="pickTag('')">清除筛选</button></div>`);
try{ if(typeof refreshEdgeFades === "function") refreshEdgeFades(view); }catch(e){}
try{ __scrollKeepEnd(__kp); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
