/* 浮生 · app 分段 25：v12 女娲式设定编辑（2026-12-11 新增，非迁移）
 *
 * 世界页两个入口：
 *   文档    查看/手编用户层设定（世界叙事、角色补充、关系），保存前先看 diff 再确认；
 *           版本历史保留最近 5 版，回滚本身也生成新版本。
 *   自定义  女娲对话：用户说想法，LLM 逐文件给修改方案预览，确认才落盘，拒绝/失败不改。
 *
 * 数据在 rp/worlddocs.js（ND_WORLDDOCS，localStorage nd_world_docs:<bookId>）。
 * 本分段只做页面与确认流程，所有用户/模型文本一律经 __worldEsc 转义。 */
"use strict";

var __wd = {
  bookId: "", tab: "world", drafts: {}, showHistory: false,
  msgs: [], pending: null, busy: false, chatDraft: "",
  session: 0, page: ""
};

function worldDocsBookId(bookId){
  if(bookId) return String(bookId);
  try{ return String(worldCurrent().runId || ""); }catch(e){ return ""; }
}
function worldDocsBookName(bookId){
  try{
    var idx = worldIndexEntry(bookId);
    return idx ? (idx.novel || "这本书") : worldName(worldCurrent());
  }catch(e){ return "这个世界"; }
}
function worldDocsEsc(s){ try{ return __worldEsc(s); }catch(e){ return String(s == null ? "" : s); } }
function worldDocsLabel(id){
  try{
    var ds = (typeof ND_WORLDDOCS !== "undefined" && ND_WORLDDOCS && ND_WORLDDOCS.DOCS) || [];
    for(var i = 0; i < ds.length; i++) if(ds[i].id === id) return ds[i].label || String(id);
  }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  return String(id || "");
}
function worldDocsDoc(id){
  try{ return ND_WORLDDOCS.read(__wd.bookId).docs[id]; }catch(e){ return { text: "", updatedAt: 0, versions: [] }; }
}
function worldDocsDraft(id){
  return Object.prototype.hasOwnProperty.call(__wd.drafts, id) ? __wd.drafts[id] : null;
}
function worldDocsText(id){
  var d = worldDocsDraft(id);
  return d == null ? worldDocsDoc(id).text || "" : d;
}
function worldDocsSetChrome(){
  try{ if(typeof NAV !== "undefined") NAV = "product"; }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  try{ document.body.classList.remove("chatmode", "immersive"); }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  try{ if(typeof tabs !== "undefined" && tabs) tabs.classList.add("hidden"); }catch(e){ console.warn("[fusheng]", e && e.message || e); }
}
function worldDocsNotice(msg){
  try{ if(typeof rpToast === "function"){ rpToast(msg); return; } }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  try{ if(typeof uiMessage === "function") uiMessage("世界设定", worldDocsEsc(msg)); }catch(e){ console.warn("[fusheng]", e && e.message || e); }
}
function worldDocsTime(at){
  if(!at) return "未记录";
  try{ return new Date(at).toLocaleString(); }catch(e){ return String(at); }
}

/* ---------- 文档页 ---------- */
function worldDocsOpen(bookId){
  bookId = worldDocsBookId(bookId);
  if(!bookId){ worldDocsNotice("还没有选中的世界：先在首页「世界」立一个世界，再来写设定。"); return; }
  if(bookId !== __wd.bookId) __wd.drafts = {}; /* 未保存草稿只属于当前世界，切书即作废，防串写 */
  __wd.bookId = bookId;
  __wd.showHistory = false;
  __wd.page = "docs";
  worldDocsSetChrome();
  try{ __backAction = worldDocsBack; }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  try{ titleEl.textContent = "世界设定"; }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  try{ subEl.textContent = worldDocsBookName(bookId) + " · 先预览，再落盘"; }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  worldDocsRender();
}
function worldDocsTab(id){
  if(!ND_WORLDDOCS || !ND_WORLDDOCS.DOC_IDS || ND_WORLDDOCS.DOC_IDS.indexOf(id) < 0) return;
  __wd.tab = id;
  __wd.showHistory = false;
  __wd.page = "docs";
  worldDocsRender();
}
function worldDocsBack(){
  __wd.session++;   /* 离开页面：在途的女娲回包一律作废，不得再改状态/重画 */
  __wd.page = "";
  showWorldHome();
}
function worldDocsRender(){
  var docs = [];
  try{ docs = ND_WORLDDOCS.listDocs(__wd.bookId); }catch(e){ docs = []; }
  var cur = null;
  for(var i = 0; i < docs.length; i++) if(docs[i].id === __wd.tab) cur = docs[i];
  if(!cur && docs.length) cur = docs[0];
  if(!cur) return;
  var id = cur.id;
  __wd.tab = id; /* 回退展示时同步状态机，草稿/保存目标与实际展示一致 */
  var text = worldDocsText(id);
  var versions = [];
  try{ versions = ND_WORLDDOCS.history(__wd.bookId, id); }catch(e){ versions = []; }
  var tabs = docs.map(function(d){
    return `<button type="button" class="wd-tab${d.id === id ? " on" : ""}" role="tab" aria-selected="${d.id === id ? "true" : "false"}" onclick="worldDocsTab('${jq(d.id)}')">${worldDocsEsc(d.label)}`
      + `<span class="wd-tab-n">${d.chars}</span></button>`;
  }).join("");
  var h = `<div class="wd-page"><div class="wd-head">`
    + `<div><div class="wd-kicker">世界设定 · ${worldDocsEsc(worldDocsBookName(__wd.bookId))}</div>`
    + `<h2 class="wd-title">设定即文件</h2>`
    + `<div class="wd-sub">三份 Markdown 只属于你；原著与蒸馏数据不会被改。保存前会先给你看 diff，确认后才落盘。</div></div>`
    + `<button type="button" class="btn ghost" onclick="worldDocsBack()">回世界</button></div>`
    + `<div class="wd-tabs" role="tablist" aria-label="设定文件">${tabs}</div>`
    + `<div class="wd-card">`
    + `<div class="wd-card-h"><span class="wd-card-t">${worldDocsEsc(cur.label)}</span>`
    + `<span class="wd-count" id="wd_count">${text.length}/${ND_WORLDDOCS.MAX_CHARS}</span></div>`
    + `<div class="hint">${worldDocsEsc(cur.hint)}</div>`
    + `<textarea id="wd_editor" class="wd-editor" spellcheck="false" placeholder="用 Markdown 写下这份设定…" oninput="worldDocsInput(this.value)">${worldDocsEsc(text)}</textarea>`
    + `<div class="btnrow wd-acts">`
    + `<button type="button" class="btn" onclick="worldDocsSave()">预览并保存</button>`
    + `<button type="button" class="btn ghost" onclick="worldDocsHistoryToggle()">版本历史 · ${versions.length} 版</button>`
    + `</div>`
    + `<div class="hint">手编也走确认：点保存会先弹出改动预览，确认后才写入。每次保存留一版，最多保留最近 ${ND_WORLDDOCS.KEEP_VERSIONS} 版。</div>`
    + `</div>`;
  if(__wd.showHistory){
    h += `<div class="wd-hist"><div class="wd-hist-h"><span>「${worldDocsEsc(cur.label)}」历史版本</span>`
      + `<button type="button" class="wh-link" onclick="worldDocsHistoryToggle()">收起 ›</button></div>`;
    if(!versions.length){
      h += `<div class="hint">还没有保存过。第一次保存后这里会出现版本，回滚也不会丢历史。</div>`;
    }else{
      h += versions.map(function(v, i){
        var excerpt = String(v.text || "").replace(/\s+/g, " ").slice(0, 80);
        return `<div class="wd-ver"><div class="wd-ver-m"><span>${String(i + 1) === "1" ? "最新" : "第 " + (i + 1) + " 近"}</span>`
          + `<span>${worldDocsEsc(worldDocsTime(v.at))}</span><span>${v.text.length} 字</span></div>`
          + `<div class="wd-ver-x">${worldDocsEsc(excerpt || "（空）")}${v.note ? " · " + worldDocsEsc(v.note) : ""}</div>`
          + `<div class="btnrow"><button type="button" class="btn ghost" onclick="worldDocsRestore('${jq(v.id)}')">回滚到这一版</button></div></div>`;
      }).join("");
    }
    h += `</div>`;
  }
  h += `<div class="hint wd-foot">这些设定会注入同修导师与群聊 prompt；没有内容时不会注入。女娲改设定也走同一条确认链。</div></div>`;
  try{ view.innerHTML = h; }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  try{ window.scrollTo(0, 0); }catch(e){ /* 单测环境 */ }
}
function worldDocsInput(v){
  __wd.drafts[__wd.tab] = String(v == null ? "" : v);
  try{
    var el = document.getElementById("wd_count");
    if(el) el.textContent = __wd.drafts[__wd.tab].length + "/" + ND_WORLDDOCS.MAX_CHARS;
  }catch(e){ console.warn("[fusheng]", e && e.message || e); }
}
function worldDocsHistoryToggle(){
  __wd.showHistory = !__wd.showHistory;
  worldDocsRender();
}
function worldDocsDiffHTML(diff, afterChars, beforeChars){
  var adds = 0, dels = 0;
  var lines = (diff || []).map(function(d){
    if(d.op === "+") adds++;
    else if(d.op === "-") dels++;
    var cls = d.op === "+" ? "wd-add" : (d.op === "-" ? "wd-del" : "wd-same");
    var mark = d.op === "+" ? "+" : (d.op === "-" ? "-" : " ");
    return `<div class="wd-line ${cls}"><span class="wd-mark">${mark}</span><span class="wd-txt">${worldDocsEsc(d.text || "")}</span></div>`;
  }).join("");
  return `<div class="wd-diffmeta"><span class="wd-tag del">-${dels}</span><span class="wd-tag add">+${adds}</span>`
    + `<span class="wd-diffchars">${beforeChars == null ? "" : beforeChars + " → "}${afterChars}/${ND_WORLDDOCS.MAX_CHARS} 字</span></div>`
    + `<div class="wd-diff">${lines || `<div class="wd-line wd-same"><span class="wd-mark"> </span><span class="wd-txt">（空）</span></div>`}</div>`;
}
async function worldDocsSave(){
  var id = __wd.tab;
  var rec = worldDocsDoc(id);
  var text = worldDocsText(id);
  var err = "";
  try{ err = ND_WORLDDOCS.validateText(id, text); }catch(e){ err = "校验失败：" + (e && e.message || e); }
  if(err){ if(typeof uiMessage === "function") await uiMessage("还没有保存", worldDocsEsc(err)); else worldDocsNotice(err); return; }
  if(text === rec.text){ worldDocsNotice("内容和上次一样，没有需要保存的改动。"); return; }
  var ok = true;
  if(typeof uiConfirm === "function"){
    ok = await uiConfirm("确认写入「" + worldDocsLabel(id) + "」",
      worldDocsDiffHTML(ND_WORLDDOCS.diffLines(rec.text, text), text.length, rec.text.length)
      + `<div class="hint" style="margin-top:10px">确认后才会写入本机，并生成一个新版本；随时可以回滚。</div>`, "确认落盘");
  }
  if(!ok) return;
  var r = null;
  try{ r = ND_WORLDDOCS.save(__wd.bookId, id, text, { note: "手编" }); }
  catch(e){ r = { ok: false, error: "写入失败：" + (e && e.message || String(e)) + "（未保存任何改动）" }; }
  if(!r || !r.ok){ if(typeof uiMessage === "function") await uiMessage("保存失败", worldDocsEsc((r && r.error) || "未知错误")); else worldDocsNotice((r && r.error) || "保存失败"); return; }
  delete __wd.drafts[id];
  worldDocsRender();
  worldDocsNotice(r.changed ? "已写入「" + worldDocsLabel(id) + "」，并留了一版历史。" : "没有改动。");
}
async function worldDocsRestore(versionId){
  var id = __wd.tab;
  var rec = worldDocsDoc(id);
  var hit = null;
  try{
    var list = ND_WORLDDOCS.history(__wd.bookId, id);
    for(var i = 0; i < list.length; i++) if(list[i].id === String(versionId || "")) hit = list[i];
  }catch(e){ hit = null; }
  if(!hit){ worldDocsNotice("找不到这个历史版本，可能已被更早的版本挤出保留范围。"); return; }
  var ok = true;
  if(typeof uiConfirm === "function"){
    ok = await uiConfirm("回滚「" + worldDocsLabel(id) + "」",
      `<div class="hint">把 ${worldDocsEsc(worldDocsTime(hit.at))} 的版本写回。回滚本身会生成一个新版本，不会删掉现有历史。</div>`
      + worldDocsDiffHTML(ND_WORLDDOCS.diffLines(rec.text, hit.text), hit.text.length, rec.text.length), "回滚");
  }
  if(!ok) return;
  var r = null;
  try{ r = ND_WORLDDOCS.restore(__wd.bookId, id, hit.id, { now: Date.now() }); }
  catch(e){ r = { ok: false, error: "回滚失败：" + (e && e.message || String(e)) + "（未改动任何设定）" }; }
  if(!r || !r.ok){ if(typeof uiMessage === "function") await uiMessage("回滚失败", worldDocsEsc((r && r.error) || "未知错误")); else worldDocsNotice((r && r.error) || "回滚失败"); return; }
  delete __wd.drafts[id];
  worldDocsRender();
  worldDocsNotice("已回滚，并生成了一个新版本。");
}

/* ---------- 女娲对话 ---------- */
function worldNuwaOpen(bookId){
  bookId = worldDocsBookId(bookId);
  if(!bookId){ worldDocsNotice("还没有选中的世界：先在首页「世界」立一个世界，再和女娲说话。"); return; }
  if(bookId !== __wd.bookId) __wd.drafts = {}; /* 切书即作废未保存草稿：与文档入口同守卫，防甲书草稿经女娲路径串进乙书 */
  __wd.bookId = bookId;
  __wd.busy = false;
  __wd.pending = null;
  __wd.chatDraft = "";
  __wd.session++;   /* 新会话：上一个请求的迟到回包一律作废 */
  __wd.page = "nuwa";
  __wd.msgs = [{
    role: "assistant",
    text: "我是女娲。告诉我你想把这个「" + worldDocsBookName(bookId) + "」改成什么样，比如「把世界改成海边旧书店」。我会逐文件给你看修改方案——你确认之前，一个字都不会写进去。"
  }];
  worldDocsSetChrome();
  try{ __backAction = worldDocsBack; }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  try{ titleEl.textContent = "自定义世界"; }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  try{ subEl.textContent = "女娲 · 先预览，确认才改"; }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  worldNuwaRender();
}
function worldNuwaMsgHTML(m){
  var cls = m.role === "user" ? "wd-msg me" : (m.role === "error" ? "wd-msg err" : "wd-msg");
  var who = m.role === "user" ? "你" : (m.role === "error" ? "没有改成" : "女娲");
  return `<div class="${cls}"><div class="wd-msg-who">${who}</div><div class="wd-msg-b">${worldDocsEsc(m.text || "").replace(/\n/g, "<br>")}</div></div>`;
}
function worldNuwaPlanHTML(plan){
  if(!plan) return "";
  var files = plan.files || [];
  var body = files.map(function(f){
    var adds = 0, dels = 0;
    (f.diff || []).forEach(function(d){ if(d.op === "+") adds++; else if(d.op === "-") dels++; });
    return `<div class="wd-plan-file"><div class="wd-plan-h"><span class="wd-plan-t">${worldDocsEsc(f.label || f.id)}</span>`
      + `<span class="wd-tag del">-${dels}</span><span class="wd-tag add">+${adds}</span>`
      + (f.changed ? "" : `<span class="wd-tag same">无变化</span>`) + `</div>`
      + (f.reason ? `<div class="wd-plan-reason">${worldDocsEsc(f.reason)}</div>` : "")
      + worldDocsDiffHTML(f.diff, f.chars, f.before == null ? null : f.before.length)
      + `</div>`;
  }).join("");
  return `<div class="wd-plan"><div class="wd-plan-k">改动方案 · ${files.length} 个文件</div>`
    + (plan.summary ? `<div class="wd-plan-sum">${worldDocsEsc(plan.summary)}</div>` : "")
    + body
    + `<div class="wd-plan-note">确认生效才会写入；放弃则一个字都不改。落盘后仍可在「文档」里回滚。</div>`
    + `<div class="btnrow wd-plan-acts"><button type="button" class="btn" onclick="worldNuwaApply()"${__wd.busy ? " disabled" : ""}>确认生效</button>`
    + `<button type="button" class="btn ghost" onclick="worldNuwaCancel()"${__wd.busy ? " disabled" : ""}>放弃</button></div></div>`;
}
function worldNuwaRender(){
  var st = null;
  try{ st = ND_WORLDDOCS.llmStatus(); }catch(e){ st = null; }
  var status = st && st.ready
    ? "模型 " + worldDocsEsc(st.model) + " · 改动先出预览，确认才落盘"
    : "还没有配置聊天模型；配置后才能让女娲改设定。现在你仍可手编「文档」。";
  var h = `<div class="wd-page wd-nuwa"><div class="wd-head">`
    + `<div><div class="wd-kicker">女娲 · ${worldDocsEsc(worldDocsBookName(__wd.bookId))}</div>`
    + `<h2 class="wd-title">把世界说成你想要的样子</h2>`
    + `<div class="wd-sub">${status}</div></div>`
    + `<button type="button" class="btn ghost" onclick="worldDocsBack()">回世界</button></div>`
    + `<div class="wd-chat">` + (__wd.msgs || []).map(worldNuwaMsgHTML).join("") + `</div>`;
  if(__wd.pending) h += worldNuwaPlanHTML(__wd.pending);
  if(__wd.busy) h += `<div class="wd-thinking">女娲正在逐文件写方案…（不会提前落盘）</div>`;
  h += `<div class="wd-compose"><textarea id="wd_chat_in" class="wd-editor wd-chat-in" rows="3" spellcheck="false" placeholder="比如：把世界改成海边旧书店，保留人物关系，但让导师说话更温柔…" oninput="worldNuwaDraft(this.value)"${__wd.busy ? " disabled" : ""}>${worldDocsEsc(__wd.chatDraft)}</textarea>`
    + `<div class="btnrow wd-compose-acts"><button type="button" class="btn" onclick="worldNuwaSend()"${__wd.busy ? " disabled" : ""}>${__wd.busy ? "正在写方案…" : "让女娲给方案"}</button>`
    + `<button type="button" class="btn ghost" onclick="worldDocsOpen('${jq(__wd.bookId)}')">手编文档 ›</button></div>`
    + `<div class="hint">只改用户层设定（世界叙事 / 角色补充 / 关系），不改蒸馏原始数据。失败或放弃都不会写入。</div></div></div>`;
  try{ view.innerHTML = h; }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  try{ if(typeof window !== "undefined" && window.scrollTo) window.scrollTo(0, document.body.scrollHeight || 0); }catch(e){ /* 单测环境 */ }
}
function worldNuwaDraft(v){ __wd.chatDraft = String(v == null ? "" : v); }
async function worldNuwaSend(){
  if(__wd.busy) return;
  var text = "";
  try{
    var el = document.getElementById("wd_chat_in");
    text = String(el && el.value != null ? el.value : __wd.chatDraft || "").trim();
  }catch(e){ text = String(__wd.chatDraft || "").trim(); }
  if(!text){ worldDocsNotice("先写下你想把世界改成什么样。"); return; }
  __wd.msgs = __wd.msgs || [];
  __wd.msgs.push({ role: "user", text: text });
  __wd.chatDraft = "";
  __wd.pending = null;            /* 新想法到来时，上一份未确认方案直接作废（从未落盘） */
  __wd.busy = true;
  var session = __wd.session;
  worldNuwaRender();
  var r = null;
  try{ r = await ND_WORLDDOCS.plan(__wd.bookId, text); }
  catch(e){ r = { ok: false, error: "女娲调用失败：" + (e && e.message || String(e)) + "（本次未改动任何设定）" }; }
  if(__wd.session !== session) return; /* 会话已作废（重开/离开）：过期回包整体丢弃 */
  __wd.busy = false;
  if(!r || !r.ok){
    __wd.msgs.push({ role: "error", text: (r && r.error) || "女娲没有给出方案，本次未改动任何设定。" });
  }else{
    __wd.pending = r.plan;
    __wd.msgs.push({ role: "assistant", text: (r.plan && r.plan.summary) || "方案写好了，先看下面的逐文件预览。" });
  }
  if(__wd.page === "nuwa") worldNuwaRender(); /* 已切去其他页：状态保留，但不得夺走当前视图 */
}
async function worldNuwaApply(){
  if(__wd.busy || !__wd.pending) return;
  var plan = __wd.pending;
  __wd.busy = true;
  worldNuwaRender();
  var r = null;
  try{ r = ND_WORLDDOCS.applyPlan(__wd.bookId, plan, { note: "女娲对话", now: Date.now() }); }
  catch(e){ r = { ok: false, error: "写入失败：" + (e && e.message || String(e)) + "（未改动任何设定）" }; }
  __wd.busy = false;
  if(!r || !r.ok){
    __wd.msgs.push({ role: "error", text: (r && r.error) || "写入失败，未改动任何设定。" });
  }else{
    var labels = (plan.files || []).map(function(f){ return f.label || f.id; });
    __wd.pending = null;
    __wd.msgs.push({ role: "assistant", text: "已写入：" + labels.join("、") + "。这次改动留了历史，去「文档」可以查看或回滚。" });
  }
  worldNuwaRender();
}
function worldNuwaCancel(){
  if(__wd.busy || !__wd.pending) return;
  __wd.pending = null;
  __wd.msgs.push({ role: "assistant", text: "好，这次不改。设定保持原样。" });
  worldNuwaRender();
}

/* 运行时挂到 window：inline onclick 用 */
window.worldDocsOpen = worldDocsOpen;
window.worldDocsTab = worldDocsTab;
window.worldDocsBack = worldDocsBack;
window.worldDocsInput = worldDocsInput;
window.worldDocsSave = worldDocsSave;
window.worldDocsHistoryToggle = worldDocsHistoryToggle;
window.worldDocsRestore = worldDocsRestore;
window.worldNuwaOpen = worldNuwaOpen;
window.worldNuwaDraft = worldNuwaDraft;
window.worldNuwaSend = worldNuwaSend;
window.worldNuwaApply = worldNuwaApply;
window.worldNuwaCancel = worldNuwaCancel;
