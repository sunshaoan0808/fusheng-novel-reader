/* 浮生 · app 分段 21：行囊与任务页（2026-12-02 新增，非迁移）。
 * 玩家自己的账本：任务日志（自记目标，未完成注入对话）、随身物品
 * （单聊/群聊走 RP_BAGQ 通用背包；穿越走世界状态自带物品，这里直接编辑）、
 * 好感手改（单聊/群聊走 RP_WIRING.setFavor；穿越改世界状态 favor）。
 * 数据都在本地，改完即落盘；注入在 sendChat 侧（app_plotline.js）。 */
"use strict";

let __bqFavNames = [];

function showBagQuest(){
  __backAction = ()=>showChat();
  document.body.classList.remove("chatmode", "immersive");
  titleEl.textContent = "🎒 行囊与任务";
  subEl.textContent = CHAT.mode === "traverse" ? (CHAT.worldName || "") :
    (CHAT.mode === "group" ? "群聊" : (CHAT.name || ""));
  const key = chatHistKey();
  const isTrav = CHAT.mode === "traverse";
  let html = `<button class="back" onclick="showChat()">${icon("back")} 返回聊天</button>`;

  /* 走剧本进度（只读，穿越且挂了剧情线时） */
  if(isTrav){
    try{
      const trav = RP_TRAVERSE.get(CHAT.travId);
      if(trav && trav.plotrunId && typeof RP_PLOTRUN !== "undefined"){
        const st = RP_PLOTRUN.load(trav.plotrunId);
        const cur = st ? RP_PLOTRUN.currentNode(st) : null;
        const stage = st ? RP_PLOTRUN.stageOf(st, st.stageId) : null;
        if(st && stage){
          const done = (stage.nodeIds || []).filter(id => (st.completedNodeIds || []).indexOf(id) >= 0).length;
          html += `<h2 class="sec">正在走的剧情</h2><div class="card">`
            + `<div class="kvline">当前幕：${esc(stage.title || "")}（${done}/${(stage.nodeIds || []).length}）</div>`
            + (cur ? `<div class="kvline">当前事件：${esc(cur.title || "")}</div>` : `<div class="kvline">本幕已走完</div>`)
            + `</div>`;
        }
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }

  /* 任务日志 */
  const qs = RP_BAGQ.quests(key);
  html += `<h2 class="sec">${icon("bookmark", 14)} 任务日志</h2><div class="card">`
    + (qs.length ? qs.map(q => `<div class="kvline" style="display:flex;gap:8px;align-items:center">`
      + `<button class="btn ghost" style="flex:none" onclick="bagqToggleQuest('${jq(q.id)}')">${q.done ? "↩️ 恢复" : "✔ 完成"}</button>`
      + `<span style="flex:1;${q.done ? "text-decoration:line-through;opacity:.55" : ""}">${esc(q.title)}</span>`
      + `<button class="btn danger" style="flex:none" onclick="bagqDelQuest('${jq(q.id)}')">删</button></div>`).join("")
      : `<div class="meta">还没有任务。在下面记一个你想达成的目标，AI 会知道并配合。</div>`)
    + `<div class="btnrow" style="margin-top:8px"><input id="bqQuestTitle" placeholder="新任务，如：查清戒指的来历" style="flex:1;background:var(--bg2);border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:8px">`
    + `<button class="btn" onclick="bagqAddQuest()">添加</button></div></div>`;

  /* 随身物品 */
  html += `<h2 class="sec">🎒 随身物品</h2>`;
  if(isTrav){
    const trav = RP_TRAVERSE.get(CHAT.travId);
    const st = trav ? RP_TRAVERSE.getState(trav.id) : { items: [] };
    html += `<div class="card"><div class="hint" style="margin-bottom:6px">每行一件，保存后生效（AI 叙述会呼应你带着的东西）。</div>`
      + `<textarea id="bqTravItems" rows="5" style="width:100%;background:var(--bg2);border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:8px">${esc((st.items || []).join("\n"))}</textarea>`
      + `<div class="btnrow" style="margin-top:8px"><button class="btn" onclick="bagqSaveTravItems()">保存物品</button></div></div>`;
  } else {
    const items = RP_BAGQ.bag(key);
    html += `<div class="card">`
      + (items.length ? items.map(it => `<div class="kvline" style="display:flex;gap:8px;align-items:center">`
        + `<span style="flex:1">${esc(it.name)}${it.n > 1 ? " ×" + it.n : ""}${it.note ? ` <span class="meta">${esc(it.note)}</span>` : ""}</span>`
        + `<button class="btn danger" style="flex:none" onclick="bagqDelItem('${jq(it.id)}')">删</button></div>`).join("")
        : `<div class="meta">背包是空的。把你随身带着的东西记下来，AI 会记得。</div>`)
      + `<div class="btnrow" style="margin-top:8px"><input id="bqItemName" placeholder="物品名" style="flex:2;background:var(--bg2);border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:8px">`
      + `<input id="bqItemN" type="number" value="1" min="1" max="999" style="flex:1;background:var(--bg2);border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:8px">`
      + `<input id="bqItemNote" placeholder="备注（可空）" style="flex:2;background:var(--bg2);border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:8px">`
      + `<button class="btn" onclick="bagqAddItem()">放入</button></div></div>`;
  }

  /* 好感手改 */
  __bqFavNames = [];
  let favRows = "";
  if(isTrav){
    const trav = RP_TRAVERSE.get(CHAT.travId);
    const st = trav ? RP_TRAVERSE.getState(trav.id) : { favor: {} };
    __bqFavNames = Object.keys(st.favor || {});
    favRows = __bqFavNames.map((nm, i) => `<div class="kvline" style="display:flex;gap:8px;align-items:center"><span style="flex:1">${esc(nm)}</span>`
      + `<input id="bqFav${i}" type="number" value="${esc(String(st.favor[nm]))}" style="width:90px;background:var(--bg2);border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:6px"></div>`).join("");
  } else if(CHAT.mode === "group"){
    __bqFavNames = (CHAT.members || []).slice();
    favRows = __bqFavNames.map((nm, i) => {
      const v = (typeof RP_WIRING !== "undefined" && RP_WIRING.favorOf) ? RP_WIRING.favorOf(CHAT.runId, nm) : 0;
      return `<div class="kvline" style="display:flex;gap:8px;align-items:center"><span style="flex:1">${esc(nm)}</span>`
        + `<input id="bqFav${i}" type="number" value="${v == null ? 0 : v}" style="width:90px;background:var(--bg2);border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:6px"></div>`;
    }).join("");
  } else if(CHAT.name){
    __bqFavNames = [CHAT.name];
    const v = (typeof RP_WIRING !== "undefined" && RP_WIRING.favorOf) ? RP_WIRING.favorOf(CHAT.runId, CHAT.name) : 0;
    favRows = `<div class="kvline" style="display:flex;gap:8px;align-items:center"><span style="flex:1">${esc(CHAT.name)}</span>`
      + `<input id="bqFav0" type="number" value="${v == null ? 0 : v}" style="width:90px;background:var(--bg2);border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:6px"></div>`;
  }
  if(favRows){
    html += `<h2 class="sec">❤ 好感（可手改）</h2><div class="card">${favRows}`
      + `<div class="btnrow" style="margin-top:8px"><button class="btn" onclick="bagqSaveFavor()">保存好感</button></div>`
      + `<div class="hint">0–100。改动立即生效，之后的好感结算在此基础上累加。</div></div>`;
  }

  html += `<div class="hint" style="margin-top:10px">未完成的任务与随身物品会写进对话提示，AI 知道你想做什么、带着什么。</div><div style="height:40px"></div>`;
  view.innerHTML = html;
  window.scrollTo(0, 0);
}

window.showBagQuest = showBagQuest;
window.bagqAddQuest = ()=>{
  const el = document.getElementById("bqQuestTitle");
  const q = RP_BAGQ.addQuest(chatHistKey(), el ? el.value : "");
  if(!q){ rpToast("先写个任务名"); return; }
  showBagQuest();
};
window.bagqToggleQuest = (id)=>{
  const key = chatHistKey();
  const q = RP_BAGQ.quests(key).filter(x => x.id === id)[0];
  if(q) RP_BAGQ.setQuestDone(key, id, !q.done);
  showBagQuest();
};
window.bagqDelQuest = (id)=>{ RP_BAGQ.delQuest(chatHistKey(), id); showBagQuest(); };
window.bagqAddItem = ()=>{
  const nm = document.getElementById("bqItemName");
  const n = document.getElementById("bqItemN");
  const note = document.getElementById("bqItemNote");
  const it = RP_BAGQ.addItem(chatHistKey(), nm ? nm.value : "", n ? n.value : 1, note ? note.value : "");
  if(!it){ rpToast("先写个物品名"); return; }
  showBagQuest();
};
window.bagqDelItem = (id)=>{ RP_BAGQ.delItem(chatHistKey(), id); showBagQuest(); };
window.bagqSaveTravItems = ()=>{
  const trav = RP_TRAVERSE.get(CHAT.travId); if(!trav) return;
  const el = document.getElementById("bqTravItems");
  const st = RP_TRAVERSE.getState(trav.id);
  st.items = (el ? el.value : "").split("\n").map(s => s.trim()).filter(Boolean).slice(0, 40);
  RP_TRAVERSE.saveState(trav.id, st);
  rpToast("物品已保存");
  showBagQuest();
};
window.bagqSaveFavor = ()=>{
  if(CHAT.mode === "traverse"){
    const trav = RP_TRAVERSE.get(CHAT.travId); if(!trav) return;
    const st = RP_TRAVERSE.getState(trav.id);
    __bqFavNames.forEach((nm, i) => {
      const el = document.getElementById("bqFav" + i);
      if(el && el.value !== ""){
        /* 渲染后 favor 可能被并发 ws 写坏或整段丢失: 重建为对象再写, 不炸整个保存 */
        if(!st.favor || typeof st.favor !== "object" || Array.isArray(st.favor)) st.favor = {};
        st.favor[nm] = Math.max(-100, Math.min(999, parseInt(el.value, 10) || 0));
      }
    });
    RP_TRAVERSE.saveState(trav.id, st);
  } else {
    __bqFavNames.forEach((nm, i) => {
      const el = document.getElementById("bqFav" + i);
      if(el && el.value !== "") RP_WIRING.setFavor(CHAT.runId, nm, Number(el.value));
    });
  }
  rpToast("好感已保存");
  showBagQuest();
};
