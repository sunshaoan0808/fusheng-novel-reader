/* 浮生 · app 分段 22：图鉴与回忆墙（2026-12-02 新增，非迁移）。
 * 把已有的三份数据变成可逛的页面：CG 图鉴（rp_wire_cg_v1 解锁名单 +
 * nd_cg_art_v1 留底图）、回忆墙（rp_wire_diary_v1 大事记）、成就汇总。
 * 数据都由扮演链路自动积累，这里只读不写。 */
"use strict";

function galleryData(){
  /* 容错口径(G3/G4/G5): 三个键都可能被写坏(截断/旧版/手抖), 非预期形状一律降级空,
   * 不让单键坏数据炸整个图鉴页; 只读不写的对外行为不变。 */
  let unlocked = [];
  try{ const u = JSON.parse(localStorage.getItem("rp_wire_cg_v1") || "{}").unlocked;
    if(Array.isArray(u)) unlocked = u; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  let art = {};
  try{
    let raw = null;
    if(typeof window !== "undefined" && typeof window.__galleryArtRaw === "string") raw = window.__galleryArtRaw;
    if(raw == null && typeof RP_STORE !== "undefined" && RP_STORE && typeof RP_STORE.getSync === "function"){
      try{ raw = RP_STORE.getSync("nd_cg_art_v1"); }catch(e){}
    }
    if(raw == null) raw = localStorage.getItem("nd_cg_art_v1");
    const a = JSON.parse(raw || "{}");
    if(a && typeof a === "object" && !Array.isArray(a)) art = a;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  const resolveArt = (src)=>{
    if(typeof src !== "string" || !src) return "";
    try{
      if(typeof RP_IMGSTORE !== "undefined" && RP_IMGSTORE && typeof RP_IMGSTORE.resolve === "function") return RP_IMGSTORE.resolve(src) || "";
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    return src;
  };
  let artMeta = {};
  try{
    const rawMeta = localStorage.getItem("nd_cg_art_meta_v1");
    const parsedMeta = JSON.parse(rawMeta || "{}");
    if(parsedMeta && typeof parsedMeta === "object" && !Array.isArray(parsedMeta)) artMeta = parsedMeta;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  const cgs = unlocked.map(id => ({ id: String(id), title: String(id),
    img: resolveArt((typeof art[id] === "string") ? art[id] : ""), meta: artMeta[String(id)] || null }));
  let diary = [];
  try{ const es = JSON.parse(localStorage.getItem("rp_wire_diary_v1") || "{}").entries;
    if(Array.isArray(es)) diary = es; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  diary = diary.filter(e => e && typeof e === "object").reverse();
  const achv = (typeof RP_ACHV !== "undefined")
    ? { n: RP_ACHV.count(), total: RP_ACHV.DEFS.length } : { n: 0, total: 0 };
  return { cgs: cgs, diary: diary, achv: achv };
}

function showGallery(){
  __backAction = ()=>showSettings();
  document.body.classList.remove("chatmode", "immersive");
  titleEl.textContent = "🖼 图鉴与回忆";
  subEl.textContent = "名场面定格 · 大事记 · 成就";
  const d = galleryData();
  const zoomId = window.__galleryZoom || "";
  const zoomCg = d.cgs.filter(c => c.id === zoomId)[0];
  let html = `<button class="back" onclick="showSettings()">${icon("back")} 返回设置</button>`;
  if(zoomCg && zoomCg.img){
    const vc = zoomCg.meta && zoomCg.meta.viewContext;
    const invalid = zoomCg.meta && zoomCg.meta.status === "invalid";
    const source = invalid ? `配图已失效：回复已修订${zoomCg.meta.invalidReason ? "（" + esc(zoomCg.meta.invalidReason) + "）" : ""}`
      : (vc && vc.excerptTail ? `取景：${esc(vc.excerptTail)}` : (zoomCg.meta && zoomCg.meta.boundRevisionId ? `绑定回复：${esc(zoomCg.meta.boundRevisionId)}` : "取景来源未记录"));
    html += `<div class="card"><div class="name" style="font-size:calc(15px * var(--fs))">${esc(zoomCg.title)}</div>`
      + `<img src="${esc(zoomCg.img)}" style="width:100%;border-radius:10px;margin-top:8px" alt="">`
      + `<div class="meta" style="margin-top:6px">${source}</div>`
      + `<div class="btnrow" style="margin-top:8px"><button class="btn ghost" onclick="galleryZoom('')">收起</button></div></div>`;
  }
  html += `<h2 class="sec">${icon("image", 14)} CG 图鉴（${d.cgs.length}）</h2>`;
  if(d.cgs.length){
    html += `<div class="cggrid">` + d.cgs.map(c =>
      `<div class="cgtile" onclick="galleryZoom('${jq(c.id)}')">`
      + (c.img ? `<img src="${esc(c.img)}" alt="">` : `<div class="cgph">${icon("image", 24)}</div>`)
      + `<div class="cgname">${esc(c.title)}</div></div>`).join("") + `</div>`
      + `<div class="hint">剧情推进时 AI 定格的名场面会自动解锁到这里；点一张看大图。</div>`;
  } else {
    html += `<div class="empty">还没有解锁 CG<br><span style="font-size:calc(12px * var(--fs))">在聊天里推进剧情，名场面会被定格收进图鉴</span></div>`;
  }
  html += `<h2 class="sec">${icon("bookmark", 14)} 回忆墙 · 大事记（${d.diary.length}）</h2>`;
  if(d.diary.length){
    html += d.diary.map(e => `<div class="card"><div class="name" style="font-size:calc(14px * var(--fs))">${esc(e.title || "大事记")}</div>`
      + `<div class="kv" style="margin-top:4px">${esc(e.body || "")}</div>`
      + (e.round != null ? `<div class="meta" style="margin-top:4px">第 ${esc(String(e.round))} 轮</div>` : "")
      + `</div>`).join("");
  } else {
    html += `<div class="empty">还没有大事记<br><span style="font-size:calc(12px * var(--fs))">剧情里的重大事件会被自动记下来，钉在这面墙上</span></div>`;
  }
  html += `<h2 class="sec">🏆 成就</h2><div class="card"><div class="kv">已解锁 ${d.achv.n}/${d.achv.total}（含「循线者」「完本者」等剧情里程碑）</div>`
    + `<div class="btnrow" style="margin-top:8px"><button class="btn ghost" onclick="showAchv()">查看成就</button></div></div>`;
  html += `<div style="height:40px"></div>`;
  view.innerHTML = html;
  window.scrollTo(0, 0);
  /* 冷启动时留底图在 IDB，同步读可能尚未预热：异步补读一次后原地重绘。 */
  try{
    if(typeof RP_STORE !== "undefined" && RP_STORE && typeof RP_STORE.getItemAsync === "function"){
      RP_STORE.getItemAsync("nd_cg_art_v1").then(function(raw){
        if(raw == null || raw === window.__galleryArtRaw) return;
        window.__galleryArtRaw = raw;
        if(titleEl && titleEl.textContent === "🖼 图鉴与回忆") showGallery();
      }).catch(function(){});
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}

window.showGallery = showGallery;
window.galleryZoom = (id)=>{ window.__galleryZoom = id || ""; showGallery(); };
