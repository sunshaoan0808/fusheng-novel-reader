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
