/* 浮生 · app 分段 03：run 数据按需加载门卫（data.js 拆包）、DAG/事件历/世界卡懒加载、立绘卡
 * v41 从 app.js 原样迁出（原 app.js 第 576–829 行，代码未改动）。经典脚本：顶层 function 仍是全局，
 * 顶层 const/let 进共享的全局词法作用域（其它脚本可按裸名访问，但不挂 window）。
 * 加载顺序见 index.html：js/app_*.js 按编号紧挨在 app.js 之前，顺序即原 app.js 内的先后。 */
/* ---------- run 数据按需加载门卫（2026-10-18 data.js 拆包）----------
 * data.js 只留 index；run 级 profiles/worldbook/rp_cards 在 data/run_<id>.js，
 * 由 RP_LAZY.ensureRun 按需拉（rp/lazy.js）。同步渲染入口（openRun/chatWith/
 * 详情页…）在数据未就绪时先画占位、到手后原样重放；消费点本身都有 || {} 兜底，
 * 最坏退空态，不会 TypeError 白屏。 */
function isRealRun(id){
  return typeof id === "string" && INDEX.some(r=>r.run_id===id);
}
function runReady(runId){
  return !!(window.__DATA__ && window.__DATA__.runs && window.__DATA__.runs[runId]);
}
function runLoadingFailed(e, replay){
  runLoadPillOff();
  window.__retryAction = replay;
  view.innerHTML = `<div class="empty">数据加载失败<br><span style="font-size:calc(12px * var(--fs))">${escH(e && e.message || e)}</span><br><button class="btn" style="margin-top:12px" onclick="window.__retryAction&&window.__retryAction()">重试</button></div>`;
}
/* #view 是否已有实质页面：整页占位（加载中/失败/骨架屏）不算实质内容。
 * 有实质内容时加载不许掀页（治点书闪烁：书架→空白页→书页），只挂浮层药丸；
 * 空页/占位时维持整页占位（冷启动直达没有可保留的页面）。 */
function viewHasRealContent(){
  if(!view || !view.innerHTML || !view.innerHTML.trim()) return false;
  var kids = view.children;
  if(kids && kids.length === 1){
    var c = kids[0];
    if(c.classList && (c.classList.contains("empty") || c.classList.contains("skelwrap")
      || c.classList.contains("ui-load-shell"))) return false; /* ui-load-shell 是 uiLoadBegin 骨架外壳,同样是占位不算实质内容 */
  }
  return true;
}
/* 加载浮层药丸：单例（重复调用只换文案不叠加），不拦截点击；
 * __runPillSeq 让浮层以最后一次 guard 调用为准：旧请求先回来不撤浮层、
 * 也不弹失败页，新请求自己负责收尾。 */
var __runPillSeq = 0;
function runLoadPillShow(text, retry){
  var el = document.getElementById("runload_pill");
  if(!el){
    el = document.createElement("div");
    el.id = "runload_pill";
    el.className = "runload-pill";
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    var spin = document.createElement("span");
    spin.className = "runload-spin";
    spin.setAttribute("aria-hidden", "true");
    el.appendChild(spin);
    el.appendChild(document.createElement("span"));
    document.body.appendChild(el);
  }
  var label = el.querySelector(".runload-label");
  if(!label){ label = /** @type {Element} */ (el.lastChild); label.className = "runload-label"; }
  label.textContent = text;
  var button = el.querySelector("button");
  if(button) button.remove();
  if(retry){
    button = document.createElement("button");
    button.type = "button"; button.className = "btn ghost";
    button.textContent = "重试"; button.onclick = retry;
    el.appendChild(button);
  }
}
/* P1-4：先保留稳定外壳；120ms 才展示，8s 给出口。重试/切页使旧请求作废。 */
function uiLoadBegin(replay, n, hint){
  var seq = ++__runPillSeq;
  var navTok = typeof __navToken === "function" ? __navToken() : 0;
  var active = true;
  function current(){ return active && seq === __runPillSeq &&
    !(typeof __navStale === "function" && __navStale(navTok)); }
  runLoadPillOff();
  if(!viewHasRealContent()) view.innerHTML = '<div class="ui-load-shell">' + skeletonHTML(n) + '</div>';
  var show = setTimeout(function(){
    if(!current()) return;
    var shell = view.querySelector && view.querySelector(".ui-load-shell");
    if(shell) shell.classList.add("is-loading");
    runLoadPillShow(hint || "正在加载…");
  }, 120);
  var slow = setTimeout(function(){
    if(current()) runLoadPillShow("仍在加载…", function(){
      if(!current()) return;
      finish(); replay();
    });
  }, 8000);
  function finish(){
    active = false; clearTimeout(show); clearTimeout(slow);
    if(seq === __runPillSeq) runLoadPillOff();
  }
  finish.current = current;
  return finish;
}
function runLoadPillOff(){
  var el = document.getElementById("runload_pill");
  if(el) el.remove();
}
/* 单个 run 未就绪 → ensureRun + 重放；返回 true 表示调用方应 return。
 * 已有实质页面时只挂浮层不掀页，失败才走整页错误页。 */
function guardRun(runId, replay, hint){
  if(runReady(runId) || typeof RP_LAZY === "undefined") return false;
  var r = INDEX.find(x=>x.run_id===runId);
  /* 2026-12-13：记录本次加载对应的导航代次。用户在加载期间点了别的底栏页时，
   * 数据回来后不许再 replay 旧页（曾把「我的」覆盖成聊天选人页）。 */
  var navTok = (typeof __navToken === "function") ? __navToken() : 0;
  var stale = function(){ return (typeof __navStale === "function") && __navStale(navTok); };
  var loading = uiLoadBegin(replay, 4, hint || ("正在加载" + (r ? "《" + r.novel + "》" : "") + "数据…"));
  RP_LAZY.ensureRun(runId).then(function(){
    if(stale() || !loading.current()){ loading(); return; }
    loading(); replay();
  }).catch(function(e){
    if(stale() || !loading.current()){ loading(); return; }
    loading(); runLoadingFailed(e, replay);
  });
  return true;
}
/* 全量 run 未齐 → ensureAllRuns + 重放（聊天选择器/穿越页要全量角色）；浮层口径同 guardRun */
function guardAllRuns(replay, hint){
  var idx = (window.__DATA__ && window.__DATA__.index) || [];
  if(idx.every(r=>runReady(r.run_id)) || typeof RP_LAZY === "undefined") return false;
  var navTok = (typeof __navToken === "function") ? __navToken() : 0;
  var stale = function(){ return (typeof __navStale === "function") && __navStale(navTok); };
  var loading = uiLoadBegin(replay, 4, hint || "正在加载角色数据…");
  RP_LAZY.ensureAllRuns().then(function(){
    if(stale() || !loading.current()){ loading(); return; }
    loading(); replay();
  }).catch(function(e){
    if(stale() || !loading.current()){ loading(); return; }
    loading(); runLoadingFailed(e, replay);
  });
  return true;
}
/* 导演"无蓝图"提示 (B14): 原著因果蓝图(worldcard)只随蒸馏剧本自带, 导入卡/自创卡没有。
   rp/director.js 的 worldcardBrief 此时返回空串, 导演照常按通用模式编排 —— 这不是故障,
   界面上说清楚, 免得用户以为导演坏了。 */
function noBlueprintNote(runId){
  try{
    if(runId && getWorldcard(runId) &&
       ((getWorldcard(runId).directorDefinitions||[]).length)) return "";
    const idx = (((window.__DATA__||{}).index)||[]).find(r=>r && r.run_id===runId);
    if(idx && idx.has_worldcard) return "";
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return "当前无原著因果蓝图（仅蒸馏剧本自带）：导演按通用模式编排剧情节奏，不引用原著事件。";
}
/* 骨架屏占位：n 个 shimmer 条，替换纯文字"加载中…" */
function skeletonHTML(n){
  n = Math.max(1, Math.min(6, n || 3));
  const ws = [94, 82, 88, 76];
  let h = `<div class="skelwrap" aria-hidden="true">`;
  for(let i=0;i<n;i++) h += `<div class="skel" style="width:${ws[i%ws.length]}%"></div>`;
  return h + `</div>`;
}
/* 世界卡 coverage.gaps 管线黑话 → 用户可读文案 */
function humanizeGap(g){
  let s = String(g == null ? "" : g);
  const m = s.match(/主题层未命中(.+?)关键词/);
  if(m){
    const kinds = m[1].replace(/economy\/culture/g, "经济/文化").replace(/\//g, "、");
    return kinds + "相关描写较少，世界书暂未收录";
  }
  s = s.replace(/(\d+)\s*个?\s*chunk/gi, "$1 段文本");
  return s;
}
/* 核心冲突清洗（只做确定性处理，不改语义、不动数据）：管线原文是
 * 「标题——展开句（赌注：…）」的结构化直出，渲染层删带冒号的括注、
 * 破折号分段取展开句一段、截断到合理长度。
 * 清洗后为空则整卡不渲染。 */
function cleanConflictText(raw){
  let s = String(raw == null ? "" : raw).trim();
  if(!s) return "";
  /* 删 （…：…） 型括注（全/半角，含「赌注：」类），循环处理嵌套残留 */
  let prev;
  do{ prev = s; s = s.replace(/（[^（）]*[：:][^（）]*）/g, "").replace(/\([^()]*[：:][^()]*\)/g, ""); }while(s !== prev);
  s = s.replace(/（\s*）|\(\s*\)/g, "");
  /* 破折号分段：管线格式恒为「标题——展开句」，取最后一段（展开句）；
   * 末段异常短（不足最长段四成）时回退取最长段 */
  const segs = s.split(/—+/).map(x => x.trim()).filter(Boolean);
  if(segs.length){
    const longest = segs.reduce((a, b) => b.length > a.length ? b : a, "");
    const last = segs[segs.length - 1];
    s = last.length >= longest.length * 0.4 ? last : longest;
  }
  /* 最长段开头若逐字重复了另一段（标题段），删掉这截重复前缀 */
  for(const g of segs){
    if(g !== s && g.length >= 4 && s.indexOf(g) === 0) s = s.slice(g.length);
  }
  s = s.replace(/\s+/g, " ").replace(/^[，。、；：·—\-\s]+/, "").replace(/[，、；\s]+$/, "").trim();
  const MAX = 96;
  if(s.length > MAX){
    const cut = s.slice(0, MAX);
    const p = Math.max(cut.lastIndexOf("。"), cut.lastIndexOf("，"), cut.lastIndexOf("；"));
    s = (p >= MAX * 0.6 ? cut.slice(0, p + 1) : cut) + "…";
  }
  return s;
}
/* anchors 是事件短语碎片：只留 ≤8 字的短词做 chip，长碎片丢弃，去重 */
function shortAnchorChips(anchors){
  const seen = {}, out = [];
  (anchors || []).forEach(a => {
    const w = String(a == null ? "" : a).trim();
    if(w && w.length <= 8 && !seen[w]){ seen[w] = 1; out.push(w); }
  });
  return out;
}
function showWorldcard(){
  const runId = RUN.run_id;
  _wcData = null;
  var loading = uiLoadBegin(showWorldcard, 4);
  const typeName = {setting:"世界概览",lore:"世界暗线",npcs:"次要人物",factions:"阵营",items:"道具",rules:"世界规则",economy:"经济",culture:"文化"};
  const render = (wc)=>{
    /* C: 只认合法数组——truthy 但非数组的坏数据(如 {} / 字符串)按「无数据」处理，
     * 不进后面的 forEach/filter 连环崩；_wcData 也绝不被坏值污染。 */
    if(!wc || !Array.isArray(wc.worldBookEntries)){
      /* P2-5: 加载失败 ≠ 确实没有数据，分开文案并给重试 */
      view.innerHTML = _wcFailed[runId]
        ? `<div class="empty">世界卡数据加载失败<br><span style="font-size:calc(12px * var(--fs));color:var(--muted,#888)">文件缺失或读取出错</span><br><button class="btn ghost" style="margin-top:10px" onclick="retryWorldcard()">重试</button></div>`
        : `<div class="empty">暂无世界卡数据<br><span style="font-size:calc(12px * var(--fs));color:var(--muted,#888)">世界卡生成后自动出现</span></div>`;
      prependRunBanner();
      return;
    }
    _wcData = wc;
    const entries = wc.worldBookEntries;
    const dd = (wc.directorDefinitions||[])[0] || {};
    const stages = dd.stages||[], nodes = dd.nodes||[], actors = dd.characters||[];
    const gaps = (dd.coverage||{}).gaps||[];
    const types = {};
    entries.forEach(e=>{ (types[e.entryType]=types[e.entryType]||[]).push(e); });
    const head = `<div class="card"><div class="kvline"><b>${esc(wc.name||"世界卡")}</b> `
      + `<span class="badge" title="世界卡对原著内容的覆盖情况">${wc.novelMaterialStatus==="complete"?"完整":"部分覆盖"}</span></div>`
      + `<div class="statgrid">`
      + `<div class="stat"><div class="v">${entries.length}</div><div class="k">世界书</div></div>`
      + `<div class="stat"><div class="v">${stages.length}</div><div class="k">导演分幕</div></div>`
      + `<div class="stat"><div class="v">${nodes.length}</div><div class="k">剧情节点</div></div>`
      + `<div class="stat"><div class="v">${actors.length}</div><div class="k">演员</div></div>`
      + `</div>`
      + (gaps.length?`<div class="kvline" style="color:var(--muted,#888);font-size:calc(12px * var(--fs))">待补：${esc(gaps.slice(0,3).map(humanizeGap).join("；"))}${gaps.length>3?"…":""}</div>`:"")
      + `</div>`;
    const conflictText = cleanConflictText(dd.coreConflict);
    const conflictChips = shortAnchorChips(dd.anchors);
    const conflict = conflictText
      ? `<h2 class="sec">核心冲突</h2><div class="card"><div class="st">${esc(conflictText)}</div>`
        + (conflictChips.length?`<div class="wb-keys">${conflictChips.map(a=>`<span class="badge">${esc(a)}</span>`).join("")}</div>`:"") + `</div>`
      : "";
    const stageHtml = stages.length ? `<h2 class="sec">导演分幕 · ${stages.length}</h2>` + stages.slice(0,40).map(s=>{
      const ns = nodes.filter(n=>n.stageId===s.id);
      return `<details class="card"><summary><b>${esc(s.title)}</b> <span class="badge">${ns.length} 节点</span></summary>`
        + (s.description?`<div class="st" style="margin:6px 0">${esc(s.description)}</div>`:"")
        + ns.slice(0,30).map(n=>`<div class="sec-item"><div class="t">${esc(n.title||"")}${n.execution==="foreground"?' <span class="badge">前台</span>':""}</div><div class="r">${esc((n.intent||"").slice(0,60))}</div></div>`).join("")
        + (ns.length>30?`<div class="r">…还有 ${ns.length-30} 个节点</div>`:"") + `</details>`;
    }).join("") : "";
    const search = `<h2 class="sec">世界书检索</h2><div class="card">`
      + `<div class="searchwrap"><input id="wc-q" placeholder="搜世界书…（如：伏魔殿）" oninput="wcSearch()"></div>`
      + `<div class="wb-keys">` + Object.keys(types).map(k=>`<span class="badge">${esc(typeName[k]||k)} ${types[k].length}</span>`).join("") + `</div>`
      + `<div id="wc-res" style="margin-top:8px"></div></div>`;
    const npcList = types.npcs||[];
    const npcHtml = npcList.length ? `<h2 class="sec">次要人物 · ${npcList.length}</h2>`
      + npcList.slice(0,60).map(e=>`<div class="rel"><div class="pair">${esc((e.key||[])[0]||"")}</div><div class="st">${esc(e.content||"").replace(/\n/g,"<br>")}</div></div>`).join("")
      + (npcList.length>60?`<div class="empty">…还有 ${npcList.length-60} 人，用上方检索查找</div>`:"") : "";
    const itemList = types.items||[];
    const itemHtml = itemList.length ? `<h2 class="sec">道具 · ${itemList.length}</h2>`
      + itemList.map(e=>`<div class="sec-item"><div class="t">${esc(e.content||"")}</div></div>`).join("") : "";
    view.innerHTML = head + conflict + stageHtml + search + npcHtml + itemHtml;
    prependRunBanner();
    window.scrollTo(0,0);
  };
  const navTok = (typeof __navToken === "function") ? __navToken() : 0;
  loadWorldcard(runId).then(function(wc){
    var current = loading.current(); loading();
    if(!current) return;
    /* 迟到守卫：TAB 不随底栏切页复位；用户点「我的」后这份世界卡不许再重放。 */
    if(TAB !== "world") return;
    if(typeof __navStale === "function" && __navStale(navTok)) return;
    if(!RUN || RUN.run_id !== runId) return;
    render(wc);
  }).catch(function(e){
    /* B: 旧版无 catch——loadWorldcard reject 或 render 对坏数据抛错时骨架永挂、
     * 浮层计时器泄漏、只留 unhandled rejection。迟到守卫同 then 分支，
     * 失败走统一错误页+重试（与 guardRun/guardAllRuns 同口径）。 */
    var cur = loading.current(); loading();
    if(!cur) return;   /* 新请求已接管(或导航已走):旧失败不许掠页 */
    if(TAB !== "world") return;
    if(typeof __navStale === "function" && __navStale(navTok)) return;
    if(!RUN || RUN.run_id !== runId) return;
    runLoadingFailed(e, showWorldcard);
  });
}
function wcSearch(){
  const qEl = /** @type {HTMLInputElement|null} */ (document.getElementById("wc-q")), box = document.getElementById("wc-res");
  if(!box || !_wcData) return;
  const kw = ((qEl&&qEl.value)||"").trim();
  if(!kw){ box.innerHTML = ""; return; }
  const hits = _wcData.worldBookEntries.filter(e=>
    (e.content||"").indexOf(kw)>=0 || (e.comment||"").indexOf(kw)>=0 ||
    (e.key||[]).join(" ").indexOf(kw)>=0).slice(0,50);
  box.innerHTML = hits.map(e=>`<div class="rel"><div class="pair">${esc(e.comment||"")} <span class="badge">${esc(e.entryType||"")}</span></div><div class="st">${esc((e.content||"").slice(0,200))}</div></div>`).join("")
    || `<div class="empty">无匹配<br><button class="btn ghost sm" style="margin-top:8px" onclick="wcClearSearch()">清空搜索</button></div>`;
}
window.wcClearSearch = ()=>{
  const qEl = /** @type {HTMLInputElement|null} */ (document.getElementById("wc-q"));
  if(qEl) qEl.value = "";
  wcSearch();
};

function showMore(){
/* 伏笔二级拆包（data.js 拆包之二）：foreshadowing 不在 run 文件里，
   未就绪先拉再渲染；下面 RUN.foreshadowing.length 不容 undefined。 */
if(RUN && RUN.run_id && RUN.foreshadowing === undefined && typeof RP_LAZY !== "undefined"){
  var _rid = RUN.run_id;
  /* 迟到守卫：伏笔脚本加载完成后若已点底栏切页，不许把旧书页重放到新页上。
   * 双条件——仍在本 tab 且导航代次未变；RUN 也须还是这本书。 */
  var _navTok = (typeof __navToken === "function") ? __navToken() : 0;
  var _stillHere = function(){
    return TAB === "more" && (!(typeof __navStale === "function") || !__navStale(_navTok))
      && typeof RUN !== "undefined" && RUN && RUN.run_id === _rid;
  };
  view.innerHTML = `<div class="empty">正在加载伏笔数据…</div>`;
  RP_LAZY.ensureRunFs(_rid).then(function(){ if(_stillHere()) showMore(); })
    .catch(function(e){ if(_stillHere()) runLoadingFailed(e, function(){ showMore(); }); });
  return;
}
const wb = RUN.worldbook;
let wbHtml = "";
if(wb && wb.length){
const cats = {};
wb.forEach(e=>{ (cats[e.category||"其他"] = cats[e.category||"其他"]||[]).push(e); });
wbHtml = `<h2 class="sec">世界观 · ${wb.length} 条</h2>
<div class="btnrow" style="margin-bottom:10px"><button class="btn ghost" onclick="loreEditor(RUN.run_id,'more')">${icon("edit")} 管理世界书</button></div>` + Object.keys(cats).map(c=>
`<div class="wb-cat">${esc(c)}</div>` + cats[c].map(e=>{ const n = normLore(e, 0); return `
<div class="rel"><div class="pair">${esc(loreTitle(n,0))}</div>
<div class="st">${esc(n.content||"")}</div>
${(n.key||[]).length?`<div class="wb-keys">${n.key.map(k=>`<span class="badge">${esc(k)}</span>`).join("")}</div>`:""}
${n.probability<100?`<div class="wb-keys"><span class="badge">概率 ${n.probability}%</span></div>`:""}
</div>`;}).join("")).join("");
}
/* D: arcs/foreshadowing/conflicts 缺失字段按空数组走——同函数下方 336-337 行
 * 本来就用 (x[0]||[]) 兜底,上方解引用必须同口径,否则字段缺失直接白屏。 */
const _arcs = RUN.arcs||[], _fs = RUN.foreshadowing||[], _cf = RUN.conflicts||[];
const arcHtml = `<h2 class="sec">人物弧光 · ${_arcs.length}</h2>` +
(_arcs.map(a=>`<div class="card"><div class="name">${esc(a.character||a.name||"")}</div>
<div class="meta">${esc(a.arc_type||"")}</div>
<div class="md">${md(a.summary||a.description||"")}</div></div>`).join("") || `<div class="empty">暂无弧光</div>`);
const fsHtml = `<h2 class="sec">伏笔 · ${_fs.length}</h2>` +
(_fs.slice(0,50).map(f=>`
<div class="sec-item"><div class="t">${esc(f.hook||"")}</div>
<div class="r">${esc(f.status||"")} ${esc(f.payoff_chunk||"")}</div></div>`).join("") ||
`<div class="empty">暂无伏笔</div>`);
const cfHtml = `<h2 class="sec">冲突点 · ${_cf.length}</h2>` +
(_cf.slice(0,50).map(c=>`
<div class="sec-item"><div class="t">${esc(c.title||c.desc||"")}</div>
<div class="r">${esc(c.chunk_range||c.evidence||"")}</div></div>`).join("") ||
`<div class="empty">暂无冲突点</div>`);
/* P0 红学三项: 方法论声明置顶, 判词曲紧随伏笔(应验链接), 脂批殿后 */
/* v41 空态：弧光/伏笔/冲突点为 0 的节不再各占一个「· 0」标题 + 空块，合成一行说明 */
const _emptySecs = [[RUN.arcs,"人物弧光"],[RUN.foreshadowing,"伏笔"],[RUN.conflicts,"冲突点"]].filter(x=>!(x[0]||[]).length).map(x=>x[1]);
const _emptyLine = _emptySecs.length ? `<div class="hint" style="margin:14px 2px">本书暂无${_emptySecs.join("、")}数据</div>` : "";
view.innerHTML = methodologyCard() + wbHtml + ((RUN.arcs||[]).length ? arcHtml : "") + ((RUN.foreshadowing||[]).length ? fsHtml : "") + foretellHtml() + ((RUN.conflicts||[]).length ? cfHtml : "") + zhipiHtml() + _emptyLine;
}
/* 立绘取卡 (B11): 蒸馏 run 从 __DATA__.rp_cards[runId] 取; 导入卡在 rp_cards 里没有这个键,
   恒 f={} —— 回落卡片库(判 RP_CARDIMPORT 在场)。外貌相关字段名取自 rp/prompt.js 的 LABELS:
   appearance_feature(外貌) / visual_identity(视觉识别) / physical_marks(身体印记) /
   voice_dressing(声音着装)。ST 卡导入不写这些字段, 此时该段留空, 绝不编造。 */
function portraitCardFor(runId, name){
  try{
    const cards = ((window.__DATA__||{}).rp_cards||{})[runId]||[];
    const c = cards.find(x=>x.name===(name||"")) || null;
    /* 蒸馏 run 已有真 run 时, rp_cards 里查不到就是真没有, 不拿同名导入卡串味 */
    if(c || (((window.__DATA__||{}).runs||{})[runId])) return c;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(typeof RP_CARDIMPORT!=="undefined" && RP_CARDIMPORT && typeof RP_CARDIMPORT.find==="function") return RP_CARDIMPORT.find(name||"") || null;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return null;
}
/* 卡片里到底有没有外貌可用文本 (genPortrait 的提示门禁) */
function hasAppearanceFor(runId, name){
  const f = ((portraitCardFor(runId, name)||{}).fields)||{};
  return [f.appearance_feature, f.visual_identity, f.physical_marks]
    .some(v=>String(v==null?"":v).trim()!=="");
}
/* 卡上没有外貌文本时, 生图浮层里的一行引导 (B11)。prompt 那一段留空, 不编造长相。 */
function portraitNoAppHint(runId, name){
  if(hasAppearanceFor(runId, name)) return "";
  return `<div class="hint" style="margin:6px 0">这张卡没有外貌描述，prompt 的「外貌」一栏留空（不编造长相）。
    可到「穿越 › 我的卡」点该卡的「编辑」，在角色字段的「外貌（appearance_feature）」补一句再生成。</div>`;
}
function portraitIsClassic(runId, name){
const c = portraitCardFor(runId, name);
const f = (c&&c.fields)||{};
const novel = ((window.__DATA__||{}).runs||{})[runId];
const nv = (novel&&novel.novel)||((c&&c.novel)||"");
const styleSrc = String(nv||"") + " " + String((novel&&novel.tags)||"") + " " + String(f.tags||"") + " " + String(f.world_type||"");
return /(红楼|水浒|西游|三国|聊斋|古风|古言|仙侠|修仙|武侠|江湖|宫斗|宫廷|朝堂|玄幻)/.test(styleSrc);
}
function portraitPrompt(runId, name, styleId){
const c = portraitCardFor(runId, name);
const f = (c&&c.fields)||{};
const novel = ((window.__DATA__||{}).runs||{})[runId];
const nv = (novel&&novel.novel)||((c&&c.novel)||"");
/* 按作品气质选画风：红楼/古风/仙侠等用工笔国风；现代题材不再硬套「中国古典小说/工笔国风」。 */
const isClassic = portraitIsClassic(runId, name);
try{
  if(typeof RP_SCENEIMG !== "undefined" && RP_SCENEIMG && typeof RP_SCENEIMG.portraitPromptFor === "function")
    return RP_SCENEIMG.portraitPromptFor(c || {name:name, fields:f, novel:nv}, name, {novel:nv, classic:isClassic, styleKey:name, style:styleId});
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
const styleTail = isClassic
  ? "工笔国风插画风格，半身像，纯色背景，高质量。"
  : "现代写实人物立绘，自然光影，半身像，纯色背景，高质量。";
const ratioLine = "人物比例：年龄、丰腴/丰满等体态描写不等于矮壮；保持正常成人的身高与人体比例，身形舒展匀称，不要五短身材、不要矮胖敦实、不要Q版短身、不要压缩腿长。";
return `${isClassic ? "中国古典小说人物立绘" : "人物立绘"}，${name}，《${nv}》中的人物。外貌：${f.appearance_feature||f.visual_identity||""}。气质服饰：${f.voice_dressing||""}。${ratioLine}${styleTail}`;
}
window.genPortrait = (runId, name)=>{
const cfg = getCfg();
const hasImageKey = cfg.imgKey || (cfg.key && RP_NET.canShareImageKey(cfg));
if(!(cfg.imgBase||cfg.base)||!hasImageKey||!cfg.imgModel){ llmNeedCfg("image"); return; }
const prompt = portraitPrompt(runId, name);
const pClassic = portraitIsClassic(runId, name);
let pStyles = [];
try{ pStyles = (typeof RP_SCENEIMG !== "undefined" && RP_SCENEIMG.styleList) ? RP_SCENEIMG.styleList("portrait", pClassic) : []; }catch(e){ pStyles = []; }
let pCurStyle = "auto";
try{ pCurStyle = RP_SCENEIMG.selectedStyle ? RP_SCENEIMG.selectedStyle("portrait") : "auto"; }catch(e){ pCurStyle = "auto"; }
const ov = document.createElement("div");
ov.className = "viewer";
ov.innerHTML = `<div class="vbox">
<div class="vhead"><span>${esc(name)} · 立绘</span><button onclick="this.closest('.viewer').remove()">✕</button></div>
<label class="scene-style-row">画风 <select id="v_style"></select></label>
<textarea id="v_prompt">${esc(prompt)}</textarea>
${portraitNoAppHint(runId, name)}
<div class="vimg" id="v_img"><div class="empty">点「生成」开始画</div></div>
<div class="btnrow">
<button class="btn" id="v_gen">${icon("palette")} 生成</button>
<button class="btn ghost" id="v_save" style="display:none">下载</button>
</div></div>`;
document.body.appendChild(ov);
try{
  const ps = /** @type {HTMLSelectElement|null} */ (ov.querySelector("#v_style"));
  if(ps){
    ps.appendChild(new Option("自动（按角色变化画风）", "auto"));
    pStyles.forEach(x=>{ ps.appendChild(new Option(x.name, x.id)); });
    ps.value = pCurStyle;
    ps.addEventListener("change", ()=>{
      try{ RP_SCENEIMG.saveSelectedStyle("portrait", ps.value); }catch(e){}
      const np = portraitPrompt(runId, name, ps.value);
      const ta = /** @type {HTMLTextAreaElement|null} */ (ov.querySelector("#v_prompt"));
      if(ta) ta.value = np;
    });
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
let portraitSeq = 0;
/** @type {HTMLButtonElement} */ (ov.querySelector("#v_gen")).onclick = async ()=>{
const seq = ++portraitSeq;
const current = ()=>seq === portraitSeq && ov.isConnected;
const sv = /** @type {HTMLButtonElement} */ (ov.querySelector("#v_save"));
sv.onclick = null;
sv.style.display = 'none';
const box = /** @type {HTMLDivElement} */ (ov.querySelector("#v_img"));
box.innerHTML = `<div class="empty">画画中…（约十几秒）</div>`;
try{
const url = await RP_NET.generateImage(cfg, /** @type {HTMLInputElement} */ (ov.querySelector("#v_prompt")).value, cfg.imgModel);
if(!current()) return;
/* v37 安全: 生图返回的 url 来自远端网关(不可信), 未转义直插 src 可被 " 截断属性注入。
 * 只放行 data:image/ 与 https:, 其余拒绝渲染。 */
const safeUrl = (typeof url === "string" && /^(data:image\/|https:\/\/)/i.test(url)) ? url : "";
if(!safeUrl){ box.innerHTML = `<div class="empty">失败：图片地址不合法</div>`; return; }
box.innerHTML = `<img src="${escH(safeUrl)}">`;
sv.style.display = "";
sv.onclick = ()=>{
if(!current()) return;
const a = document.createElement("a");
a.href = url; a.download = name + "-立绘.png";
document.body.appendChild(a); a.click(); a.remove();
};
}catch(e){ if(current()) box.innerHTML = `<div class="empty">失败：${esc(e.message)}</div>`; }
};
};


/* ===== 场景配图（2026-11-24 双通道 MVP）：大图查看 / 落盘压缩 / 每聊限量 / 手动配图浮层 ===== */
window.viewImgFull = (src)=>{
if(typeof src !== "string") return;
/* 新旧图统一入口：ref 先解析为 data URL（取不到返回空串），旧 data/https 原样放行。 */
let resolved = src;
try{
if(typeof RP_IMGSTORE !== "undefined" && RP_IMGSTORE && typeof RP_IMGSTORE.resolve === "function"){
resolved = RP_IMGSTORE.resolve(src);
}
}catch(e){ resolved = src; }
if(typeof resolved !== "string" || !/^(data:image\/|https:\/\/)/i.test(resolved)) return;
const ov = document.createElement("div");
ov.className = "viewer";
ov.innerHTML = `<div class="vbox"><div class="vhead"><span>图片</span><button onclick="this.closest('.viewer').remove()">✕</button></div><div class="vimg"><img src="${escH(resolved)}"></div></div>`;
ov.addEventListener("click", (e)=>{ if(e.target === ov) ov.remove(); });
document.body.appendChild(ov);
};
/* data URL 落盘前压缩：最长边 768、JPEG 0.82（一张约 60-150KB）；
 * 非 data: 或解码失败原样返回，绝不因为压缩丢图。 */
window.shrinkImgForStore = (dataUrl)=>{
return new Promise((resolve)=>{
if(typeof dataUrl !== "string" || dataUrl.indexOf("data:image/") !== 0){ resolve(dataUrl); return; }
try{
const img = new Image();
img.onload = ()=>{
try{
const scale = Math.min(1, 768 / Math.max(img.width || 1, img.height || 1));
if(scale >= 1 && dataUrl.length < 300000){ resolve(dataUrl); return; }
const cv = document.createElement("canvas");
cv.width = Math.round((img.width || 1) * scale);
cv.height = Math.round((img.height || 1) * scale);
cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
resolve(cv.toDataURL("image/jpeg", 0.82));
}catch(e){ resolve(dataUrl); }
};
img.onerror = ()=>resolve(dataUrl);
img.src = dataUrl;
}catch(e){ resolve(dataUrl); }
});
};
/* 每聊配图上限 30 张（场景图 + 定格图合计），超出从最老的开始摘图（卡面文字保留） */
window.capChatImgs = (h)=>{
try{
let n = 0;
for(const m of h){ if(!m) continue; if(m.scene && m.scene.img) n++; if(m.cgImg) n++; }
for(const m of h){
if(n <= 30) break;
if(!m) continue;
/* 去重后的引用也可能仍在图库、归档或别的消息里。这里只摘字段。 */
if(m.scene && m.scene.img){ delete m.scene.img; m.scene.imageStatus = "evicted"; delete m.scene.imageBinding; delete m.scene.boundRevisionId; n--; if(n <= 30) break; }
if(m.cgImg){ delete m.cgImg; m.cgImgStatus = "evicted"; delete m.cgBinding; n--; }
}
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
};
/* ===== 场景配图人物锚点/场景上下文（2026-12-15 宿醉配图修复）=====
 * runId：穿越模式 CHAT.runId 为空，取会话绑定的书本 worldId，否则配图取不到角色卡。
 * 在场名单：场景卡 present 优先，缺失时从上一张场景卡/当前会话角色/本幕演员补齐。
 * 外貌锚点：统一走 RP_SCENEIMG.characterAnchor（含性别/年龄/纹身等标志特征，不再 40 字截断）。 */
function __sceneRunId(){
try{
if(typeof CHAT === "undefined" || !CHAT) return "";
if(CHAT.mode === "traverse" && CHAT.travId && typeof RP_TRAVERSE !== "undefined"){
const t = RP_TRAVERSE.get(CHAT.travId);
if(t && t.worldKind === "book" && t.worldId) return t.worldId;
}
return CHAT.runId || "";
}catch(e){ return ""; }
}
function __scenePresentNames(card, msg, history, idx){
const names = [];
const add = (n)=>{ n = String(n == null ? "" : n).trim(); if(n && names.indexOf(n) < 0) names.push(n); };
if(card && Array.isArray(card.present)) card.present.forEach(add);
if(!names.length && Array.isArray(history)){
const at = (typeof idx === "number") ? idx : history.length;
for(let j = at - 1; j >= 0; j--){
const sc = history[j] && history[j].scene;
if(sc && Array.isArray(sc.present) && sc.present.length){ sc.present.forEach(add); break; }
}
}
try{
if(!names.length && typeof CHAT !== "undefined" && CHAT){
/* 只有场景卡完全没有在场名单时才兜底；有显式在场时绝不能把同幕演员/群成员全塞进来，
 * 否则爸爸/无关角色会每张图都出现。 */
if(CHAT.mode === "group" && Array.isArray(CHAT.members)) CHAT.members.slice(0, 4).forEach(add);
else if(CHAT.mode === "traverse" && CHAT.travId && typeof RP_TRAVERSE !== "undefined"){
const t = RP_TRAVERSE.get(CHAT.travId);
if(t){
if(t.plotrunId && typeof RP_PLOTRUN !== "undefined"){
const st = RP_PLOTRUN.load(t.plotrunId);
if(st && st.stageId && typeof RP_PLOTRUN.stageActorsOf === "function"){
const actors = RP_PLOTRUN.stageActorsOf(st.runId, st.stageId) || [];
actors.slice(0, 4).forEach(add);
}
}
if(!names.length && t.charName) add(t.charName);
}
}
else if(CHAT.name) add(CHAT.name);
}
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
return names;
}
function __sceneAppearance(runId, names, source = typeof CHAT !== "undefined" ? CHAT : null){
const out = {};
const findPortraitCard = (nm)=>{
try{
if(typeof portraitCardFor === "function"){
const hit = portraitCardFor(runId, nm);
if(hit) return hit;
}
if(source && (!source.mode || source.mode === "single")){
if(typeof portraitCardFor === "function"){
const cur = portraitCardFor(runId, source.name);
if(cur) return cur;
}
/* 导入卡只有一张且卡名≠在场角色名（如卡名「十二年的冬夏」/角色「林若澄」）：
 * 从卡片库找内容里确实提到该角色的卡，只有一张卡时直接兜底，不跨卡串味。 */
if(typeof RP_CARDIMPORT !== "undefined" && RP_CARDIMPORT && typeof RP_CARDIMPORT.list === "function"){
const list = RP_CARDIMPORT.list() || [];
const nm2 = String(nm || ""), cn = String(source.name || "");
if(list.length){
let hit = null;
for(const c of list){
if(!c) continue;
if(String(c.name || "") === nm2 || String(c.name || "") === cn){ hit = c; break; }
if(nm2 && String(c.greeting || "").indexOf(nm2) >= 0){ hit = c; break; }
if(nm2 && Array.isArray(c.worldbook) && c.worldbook.some(e => String((e && e.content) || "").indexOf(nm2) >= 0)){ hit = c; break; }
if(nm2 && String((c.fields && c.fields.core_identity) || "").indexOf(nm2) >= 0){ hit = c; break; }
}
if(!hit && list.length === 1) hit = list[0];
if(hit) return hit;
}
}
}
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
return null;
};
for(const nm of (names || [])){
try{
/* 导入卡可能只有一张卡(卡名≠角色名), 先按人物名找, 找不到回退当前单聊卡;
 * 把整张卡传给 characterAnchor, 让它从 worldbook/开场白补外貌锚点。 */
const card = findPortraitCard(nm);
const f = (card || {}).fields || {};
let anchor = "";
if(typeof RP_SCENEIMG !== "undefined" && typeof RP_SCENEIMG.characterAnchor === "function") anchor = RP_SCENEIMG.characterAnchor(card || f, nm);
if(!anchor) anchor = f.appearance_feature || f.visual_identity || f.physical_marks || "";
if(anchor) out[nm] = anchor;
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
return out;
}
/* 无新场景标记的回复沿用上一张场景卡的场景（地点/时段/天气/在场），
 * 让「每幕」自动配图不会因 AI 未重复输出标记而中断；开场白无上一张卡时用在场名单兜底。 */
/* 本轮只输出了局部场景标记（例如只有天气）时，把上一张场景卡的地点/时段/在场补回来；
 * 否则场景卡只剩「场景变化 · 雨」，在场名单缺失还会回退成整幕演员把人塞进配图。 */
function __sceneMergePrev(history, idx, scene){
try{
if(!scene || typeof scene !== "object" || !Array.isArray(history)) return scene;
for(let j = idx - 1; j >= 0; j--){
const s = history[j] && history[j].scene;
if(!s || typeof s !== "object") continue;
["place", "period", "weather", "weatherName", "present"].forEach((k)=>{
const cur = scene[k];
const missing = (cur == null || cur === "") || (Array.isArray(cur) && !cur.length);
if(missing && s[k] != null && !(Array.isArray(s[k]) && !s[k].length)) scene[k] = Array.isArray(s[k]) ? s[k].slice() : s[k];
});
break;
}
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
return scene;
}
function __sceneFallbackFor(history, idx, opts){
/** @type {{ place?: any, period?: any, weather?: any, weatherName?: any, diary?: any, present: any[] } | null} */
let base = null;
if(Array.isArray(history)){
for(let j = idx - 1; j >= 0; j--){
const s = history[j] && history[j].scene;
if(!s || typeof s !== "object") continue;
if(!(s.place || s.period || s.weather || s.weatherName || (Array.isArray(s.present) && s.present.length))) continue;
base = {place: (s.place && s.place !== "开场") ? s.place : "",
period: s.period || "", weather: s.weather || "", weatherName: s.weatherName || "",
present: Array.isArray(s.present) ? s.present.slice() : []};
break;
}
}
if(!base) base = {present: []};
/* 导入酒馆卡没有 <scene> 协议: 从消息里的 :::newspaper 状态栏/<scene> 标记补地点/时段/天气/在场角色。 */
let __np = null;
try{
if(typeof RP_SCENEIMG !== "undefined" && Array.isArray(history) && history[idx]){
const __raw = history[idx].content || "";
const __getSceneFields = (typeof RP_SCENEIMG.parseSceneFields === "function")
? RP_SCENEIMG.parseSceneFields(__raw)
: (typeof RP_SCENEIMG.parseNewspaperScene === "function" ? RP_SCENEIMG.parseNewspaperScene(__raw) : null);
__np = __getSceneFields;
if(__np){
if((!base.place || base.place === "开场") && __np.place) base.place = __np.place;
if(!base.period && __np.period) base.period = __np.period;
if(!base.weatherName && __np.weatherName) base.weatherName = __np.weatherName;
if(!base.diary && __np.diary) base.diary = __np.diary;
if(!base.weather && __np.weather) base.weather = __np.weather;
}
}
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
const names = __scenePresentNames(base, null, null, 0);
if(names.length) base.present = names;
if(__np && __np.person && typeof CHAT !== "undefined" && CHAT && CHAT.mode === "single") base.present = [__np.person];
if(!base.place && opts && opts.opening) base.place = "开场";
if(!base.place && !base.period && !base.weather && !base.weatherName && !base.present.length) return null;
return base;
}
/* 生图特征「以后不画」UI helper：聊天键、排除状态、按人排除映射、特征 chip HTML。
 * 纯 UI 拼装，不内联事件：checkbox 只带 data-name/data-trait，由统一 change 委托处理。 */
function __sceneChatKey(){
try{ return (typeof chatHistKey === "function") ? String(chatHistKey() || "") : ""; }catch(e){ return ""; }
}
function __sceneExclState(){
try{
if(typeof RP_IMGLOOK !== "undefined" && RP_IMGLOOK && typeof RP_IMGLOOK.loadExcl === "function") return RP_IMGLOOK.loadExcl(__sceneChatKey());
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
return {version: 1, byName: {}, updatedAt: ""};
}
function __sceneExclMap(names, state){
const out = {};
try{
if(typeof RP_IMGLOOK === "undefined" || !RP_IMGLOOK || typeof RP_IMGLOOK.excludedFor !== "function") return out;
for(const nm of (names || [])){
const arr = RP_IMGLOOK.excludedFor(state, nm);
if(Array.isArray(arr) && arr.length) out[nm] = arr.slice();
}
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
return out;
}
function __sceneLookChipsHTML(names, appearance, state){
try{
if(typeof RP_IMGLOOK === "undefined" || !RP_IMGLOOK || typeof RP_IMGLOOK.parseTraits !== "function") return "";
const app = (appearance && typeof appearance === "object") ? appearance : {};
const rows = [];
for(const rawName of (names || [])){
const nm = String(rawName == null ? "" : rawName);
const traits = RP_IMGLOOK.parseTraits(app[nm] == null ? "" : String(app[nm]));
if(!traits.length) continue;
const excl = (typeof RP_IMGLOOK.excludedFor === "function") ? RP_IMGLOOK.excludedFor(state, nm) : [];
const chips = traits.map((tr)=>{
const on = Array.isArray(excl) && excl.indexOf(tr.id) >= 0;
const attrs = `data-name="${esc(nm)}" data-trait="${esc(tr.id)}"`;
return on
? `<label class="scene-look-chip on"><input type="checkbox" ${attrs} checked><span>${esc(tr.name || tr.id)}</span></label>`
: `<label class="scene-look-chip"><input type="checkbox" ${attrs}><span>${esc(tr.name || tr.id)}</span></label>`;
}).join("");
rows.push(`<div class="scene-look-person"><div class="scene-look-name">${esc(nm)}</div><div class="scene-look-chips">${chips}</div></div>`);
}
if(!rows.length) return `<div class="scene-look-empty">在场人物暂无可排除特征</div>`;
return rows.join("");
}catch(e){ console.warn('[fusheng]', e && e.message || e); return ""; }
}
/* 场景画风：按聊天/作品判断古典或现代，交给 RP_SCENEIMG.styleFor 挑选具体画风。 */
function __sceneClassicStyle(runId, source = typeof CHAT !== "undefined" ? CHAT : null){
try{
  const D = /** @type {Partial<NdDataIndex>} */ (window.__DATA__ || {});
  const run = (D.runs || {})[runId] || {};
  let src = [run.novel, run.tags, runId].join(" ");
  if(source && source.name && typeof RP !== "undefined" && typeof RP.findCard === "function"){
    const c = RP.findCard(runId, source.name);
    const f = (c && c.fields) || {};
    src += " " + String((c && c.novel) || "") + " " + String((c && c.description) || "").slice(0, 200) + " " + String(f.tags || "") + " " + String(f.world_type || "");
  }
  if(!String(src).trim()) return false;
  return /(红楼|水浒|西游|三国|聊斋|古风|古言|仙侠|修仙|武侠|江湖|宫斗|宫廷|朝堂|玄幻)/.test(src);
}catch(e){ return false; }
}
/* 场景卡「配图/重画」浮层：prompt 先行可改（沿用立绘浮层模式），生成后预览、保存才挂卡 */
window.sceneImgForm = (idx)=>{
const k = chatHistKey();
const h = getHistSafe(k);
const m = h[idx];
if(!m || typeof RP_SCENEIMG === "undefined") return;
const mid = __sceneAutoMidOf(m);
const revisionOf = x => RP_SCENEIMG.revisionIdOf ? RP_SCENEIMG.revisionIdOf(x) : String(x.revisionId || "");
const rid = revisionOf(m);
if(!mid || !rid){
  if(typeof rpToast === "function") rpToast("无法确认消息版本，请重新打开聊天");
  return;
}
let scene = m.scene || null;
if(!scene && typeof parseSceneTail === "function"){
const stl = parseSceneTail(m.content || "");
if(stl && stl.card) scene = stl.card;
}
scene = scene || {};
const runId = __sceneRunId();
const names = __scenePresentNames(scene, m, h, idx);
const appearance = __sceneAppearance(runId, names);
const promptScene = Object.assign({}, scene, {present: names.length ? names : (scene.present || [])});
const exKey = __sceneChatKey() || k;
let exclState = __sceneExclState();
let exclusions = __sceneExclMap(names, exclState);
const __runId0 = __sceneRunId();
const prompt0 = RP_SCENEIMG.buildPrompt(promptScene, {runId: __runId0, appearance, excerpt: m.content || "", exclusions, styleKey: names[0] || "", classic: __sceneClassicStyle(__runId0)});
const savedPrompt = (typeof scene.imgPrompt === "string" && scene.imgPrompt.trim()) ? scene.imgPrompt : "";
const initialPrompt = savedPrompt || prompt0;
const ov = document.createElement("div");
ov.className = "viewer";
ov.innerHTML = `<div class="vbox">
<div class="vhead"><span>场景配图${scene.place ? " · " + esc(scene.place) : ""}</span><button onclick="this.closest('.viewer').remove()">✕</button></div>
<style>.scene-style-row{display:flex;align-items:center;gap:8px;margin:0 0 8px;font-size:calc(13px * var(--fs));color:var(--ink-dim)}.scene-style-row select{flex:1;min-width:0;padding:7px 9px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--card);color:var(--ink);font-family:inherit;font-size:calc(13px * var(--fs))}</style>
<label class="scene-style-row">画风 <select id="v_style"></select></label>
<textarea id="v_prompt">${esc(initialPrompt)}</textarea>
<details class="scene-look" id="v_look_box"><summary>生图特征（以后不画）</summary><div id="v_look" class="scene-look-body"></div><div id="v_look_hint" class="scene-look-hint"></div></details>
<div class="vimg" id="v_img"><div class="empty">点「生成」开始画（免费通道繁忙时可能要多试一次）</div></div>
<div class="btnrow">
<button class="btn" id="v_gen">生成</button>
<button class="btn ghost" id="v_save" style="display:none">挂到场景卡</button>
</div></div>`;
document.body.appendChild(ov);
const ta = /** @type {HTMLTextAreaElement} */ (ov.querySelector("#v_prompt"));
const styleSel = /** @type {HTMLSelectElement|null} */ (ov.querySelector("#v_style"));
if(styleSel){
  try{
    styleSel.appendChild(new Option("自动（按角色变化画风）", "auto"));
    if(RP_SCENEIMG.styleList) RP_SCENEIMG.styleList("scene", __sceneClassicStyle(__sceneRunId())).forEach(x=>{ styleSel.appendChild(new Option(x.name, x.id)); });
    styleSel.value = (RP_SCENEIMG.selectedStyle ? RP_SCENEIMG.selectedStyle("scene") : "auto");
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  styleSel.addEventListener("change", ()=>{
    if(RP_SCENEIMG.saveSelectedStyle && RP_SCENEIMG.saveSelectedStyle("scene", styleSel.value) !== true){
      styleSel.value = RP_SCENEIMG.selectedStyle ? RP_SCENEIMG.selectedStyle("scene") : "auto";
      rpToast("画风保存失败，未修改提示词"); return;
    }
    const next = RP_SCENEIMG.buildPrompt(promptScene, {runId: __sceneRunId(), appearance, excerpt: m.content || "", exclusions, styleKey: names[0] || "", classic: __sceneClassicStyle(__sceneRunId()), style: styleSel.value});
    ta.value = next; lastAutoPrompt = next;
    const lh = ov.querySelector("#v_look_hint"); if(lh) lh.textContent = "已按所选画风重算提示词";
  });
}
const lookBody = ov.querySelector("#v_look");
const lookHint = ov.querySelector("#v_look_hint");
let lastAutoPrompt = savedPrompt ? null : prompt0;
if(lookBody){
lookBody.innerHTML = __sceneLookChipsHTML(names, appearance, exclState);
lookBody.addEventListener("change", /** @param {Event & { target: Element|null }} ev */ (ev)=>{
const cb = ev.target && ev.target.closest ? ev.target.closest('input[type="checkbox"][data-name][data-trait]') : null;
if(!cb) return;
const nm = cb.getAttribute("data-name") || "";
const traitId = cb.getAttribute("data-trait") || "";
try{
if(typeof RP_IMGLOOK === "undefined" || !RP_IMGLOOK) return;
let state = RP_IMGLOOK.loadExcl(exKey);
state = RP_IMGLOOK.toggleExcluded(state, nm, traitId);
state = RP_IMGLOOK.saveExcl(exKey, state);
exclState = state;
exclusions = __sceneExclMap(names, exclState);
const nextPrompt = RP_SCENEIMG.buildPrompt(promptScene, {runId: __sceneRunId(), appearance, excerpt: m.content || "", exclusions, styleKey: names[0] || "", classic: __sceneClassicStyle(__sceneRunId()), style: styleSel ? styleSel.value : undefined});
if(ta.value === lastAutoPrompt){
ta.value = nextPrompt;
lastAutoPrompt = nextPrompt;
if(lookHint) lookHint.textContent = "";
}else if(lookHint){
lookHint.textContent = "提示词已手动修改，本次不覆盖；新的「以后不画」设置将在下次重算/重开浮层时生效";
}
}catch(e){ cb.checked = !cb.checked; if(lookHint) lookHint.textContent = "排除设置保存失败，未生效"; rpToast("排除设置保存失败"); console.warn('[fusheng]', e && e.message || e); }
});
}
/* 免费通道出图用英文 prompt（sana 读不懂中文）：先把实际要发的英文填进框里，所见即所发 */
try{
if(RP_SCENEIMG.channelOf(getCfg(), getRpCfg()) === "pollinations"){
const trBase = ta.value;
RP_SCENEIMG.translatePrompt(getCfg(), trBase).then((en)=>{
if(document.body.contains(ov) && en && en !== trBase && ta.value === trBase){
ta.value = en;
if(lastAutoPrompt === trBase) lastAutoPrompt = en;
}
}).catch(()=>{});
}
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* 生成和挂卡共用只读输入快照，不在保存时回读表单。 */
function attachPreview(m2, storedRef, ta){
  m2.scene.img = storedRef;
  m2.scene.imgPrompt = ta.value;
}
const generatePreview = ta => RP_SCENEIMG.generate(getCfg(), getRpCfg(), ta.value, seed++);
let seed = Date.now() % 100000, request = 0, preview = null;
const saveButton = /** @type {HTMLButtonElement} */ (ov.querySelector("#v_save"));
const box = /** @type {HTMLDivElement} */ (ov.querySelector("#v_img"));
/** @type {HTMLButtonElement} */ (ov.querySelector("#v_gen")).onclick = async ()=>{
const seq = ++request, input = Object.freeze({value:ta.value});
preview = null;
saveButton.textContent = "挂到场景卡";
box.innerHTML = `<div class="empty">画画中…（十几秒到一分钟）</div>`;
saveButton.style.display = "none";
try{
const url = await generatePreview(input);
if(seq !== request) return;
/* 远端返回不可信：只放行 data:image/ 与 https:（同立绘口径）；
 * 再等图片真加载出来才给保存——免费通道 503 时 <img> 只会裂图，先验活。 */
const safeUrl = (typeof url === "string" && /^(data:image\/|https:\/\/)/i.test(url)) ? url : "";
if(!safeUrl){ box.innerHTML = `<div class="empty">失败：图片地址不合法</div>`; return; }
await new Promise((res, rej)=>{
const im = new Image();
im.onload = res; im.onerror = ()=>rej(new Error("通道繁忙或图片加载失败，稍后再点一次生成"));
im.src = safeUrl;
});
if(seq !== request) return;
preview = {url:safeUrl, input, saving:false, ref:null, imgId:null};
box.innerHTML = `<img src="${escH(safeUrl)}">`;
saveButton.style.display = "";
}catch(e){ if(seq === request) box.innerHTML = `<div class="empty">失败：${esc(e.message)}</div>`; }
};
saveButton.onclick = async ()=>{
const shot = preview;
if(!shot || shot.saving) return;
shot.saving = true;
try{
const stored = shot.ref || await window.shrinkImgForStore(shot.url);
if(shot !== preview) return;
const h2 = JSON.parse(JSON.stringify(getHistSafe(k)));
const index = h2.findIndex(x => __sceneAutoMidOf(x) === mid);
const m2 = h2[index];
if(!m2 || revisionOf(m2) !== rid){
  preview = null;
  saveButton.style.display = "none";
  if(typeof rpToast === "function") rpToast("消息已变更，请重新打开配图");
  return;
}
/* 重试只重写历史，不重复入库或签发图号。 */
if(!shot.ref){
  const name = scene.place ? String(scene.place) : "scene";
  shot.ref = stored;
  try{
    if(typeof RP_IMGSTORE !== "undefined" && RP_IMGSTORE && RP_IMGSTORE.store)
      shot.ref = RP_IMGSTORE.store(stored, {kind:"image", name}) || stored;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(typeof RP_IMAGEPACK !== "undefined" && RP_IMAGEPACK && RP_IMAGEPACK.issue)
      shot.imgId = RP_IMAGEPACK.issue({kind:"scene", ref:shot.ref, prompt:shot.input.value, name});
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
if(!m2.scene) m2.scene = scene;
attachPreview(m2, shot.ref, shot.input);
if(shot.imgId != null) m2.scene.imgId = shot.imgId;
else delete m2.scene.imgId;
try{
  if(typeof RP_SCENEIMG !== "undefined" && RP_SCENEIMG.bindingFor){
    const view = RP_SCENEIMG.framingContext
      ? RP_SCENEIMG.framingContext(m2.scene, {excerpt: m2.content || "", history: h2, historyIndex: index, appearance: appearance}) : {};
    m2.scene.imageBinding = RP_SCENEIMG.bindingFor(m2, view, "scene");
    m2.scene.boundRevisionId = rid;
    m2.scene.imageStatus = "valid";
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
try{ if(typeof markFreshImg === "function"){ markFreshImg(stored); markFreshImg(shot.ref); } }catch(e){ console.warn('[fusheng]', e && e.message || e); }
window.capChatImgs(h2);
if(!__saveSceneHistory(k, h2)){
  saveButton.textContent = "重试保存";
  if(typeof rpToast === "function") rpToast("配图仅在内存中，历史保存失败，请重试");
  return;
}
preview = null;
ov.remove();
if(typeof rpToast === "function") rpToast("配图已挂到场景卡");
__chatRenderSig = null; renderChat();
}finally{ shot.saving = false; }
};
};

function __commitLiveHistory(k, history){
  try{
    const live = getHist(k);
    if(Array.isArray(live) && Array.isArray(history) && live !== history){
      live.splice(0, live.length, ...JSON.parse(JSON.stringify(history)));
    }
  }catch(e){}
}
function __saveSceneHistory(k, history){
  try{
    const result = saveHist(k, history);
    if(result && result.ok === true){ __commitLiveHistory(k, history); return true; }
    if(result && result.pending){
      result.pending.then(function(ok){ if(!ok && typeof rpToast === "function") rpToast("配图仅在内存中，历史保存失败，请重试"); });
    }
    return false;
  }catch(e){ return false; }
}
function __saveAutoSceneHistory(k, history, scene, mid){
  const ok = __saveSceneHistory(k, history);
  if(!ok){
    Object.defineProperty(scene, "__autoSaveFailed", {value:true, configurable:true, enumerable:false});
    try{
      const live = getHist(k), liveMsg = live && live.find ? live.find(x => __sceneAutoMidOf(x) === String(mid || "")) : null;
      if(liveMsg && liveMsg.scene) Object.defineProperty(liveMsg.scene, "__autoSaveFailed", {value:true, configurable:true, enumerable:false});
    }catch(e){}
    if(typeof rpToast === "function") rpToast("自动配图保存失败，可重新配图");
  }else delete scene.__autoSaveFailed;
  return ok;
}

/* ===== 场景自动配图（2026-12-15）：LLM 正文落定后自动为场景卡生图 =====
 * 触发：sendChatText / regenMsg 落盘后调 autoSceneImgsAfterSend（不 await，不阻塞阅读与输入）。
 * 流程：频率闸门（RP_SCENEIMG.shouldAutoScene）→ 卡上挂内存占位 __autoPending 并重绘
 *       → 后台 RP_SCENEIMG.autoSceneImage（内部静默重试）→ 成功压图挂 m.scene.img 落盘重绘；
 *       失败静默移除占位，不弹错。 */
window.__sceneAutoPending = new Map();
window.__sceneAutoSeq = window.__sceneAutoSeq || {};
window.__sceneAutoAbort = window.__sceneAutoAbort || {};
function __setSceneAutoPending(card, on){
if(!card || typeof card !== "object") return;
try{
if(on){
Object.defineProperty(card, "__autoPending", {value: true, configurable: true, writable: true, enumerable: false});
}else{
try{ delete card.__autoPending; }catch(e){}
if(card.__autoPending){
try{ Object.defineProperty(card, "__autoPending", {value: false, configurable: true, writable: true, enumerable: false}); }catch(e){}
}
}
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function __sceneAutoMidOf(m){
return String((m && (m.mid || m.id)) || "");
}
async function __runSceneAutoImg(k, mid, card, msg, opts){
opts = opts || {};
const pending = window.__sceneAutoPending;
const owner = {mid, card};
const old = pending.get(k);
if(old) __setSceneAutoPending(old.card,false);
pending.set(k,owner);
const active = ()=>pending.get(k) === owner && !(ac && ac.signal.aborted) &&
  (opts._autoToken == null || window.__sceneAutoSeq[k] === opts._autoToken);
__setSceneAutoPending(card, true);
/* 同聊新一次自动配图触发时 abort 仍在飞的旧生图请求（不只靠回来丢弃结果），
 * 避免旧请求继续占网关/继续计费；不同聊互不影响可并行。 */
const aborts = window.__sceneAutoAbort;
const activeToken = ()=>opts._autoToken == null || window.__sceneAutoSeq[k] === opts._autoToken;
const prevAc = aborts[k];
if(prevAc){ try{ prevAc.abort(); }catch(e){} }
const ac = (typeof AbortController === "function") ? new AbortController() : null;
if(ac) aborts[k] = ac;
try{
/* 补拉期间可能切书或原地更换群成员，后续只用发起时的身份。 */
const source = {mode:CHAT.mode, name:CHAT.name};
const runId = __sceneRunId();
const names = __scenePresentNames(card, msg, null, 0);
const promptScene = Object.assign({}, card, {present:names});
const exclusions = __sceneExclMap(names, __sceneExclState());
const boundRevisionId = (typeof RP_SCENEIMG.revisionIdOf === "function") ? RP_SCENEIMG.revisionIdOf(msg) : "";
const excerpt = msg.content || "";
/* 走原著线/穿越会话不经过 chatWith，run 数据（rp_cards）可能还没拉；先补拉再取人物锚点 */
try{
if(runId && typeof RP_LAZY !== "undefined" && typeof RP_LAZY.ensureRun === "function"
&& typeof runReady === "function" && !runReady(runId)) await RP_LAZY.ensureRun(runId);
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(!active()) return;
const appearance = __sceneAppearance(runId, names, source);
const seedKey = (runId || "") + "|" + names.slice().sort().join("|");
const cfg = (typeof getCfg === "function") ? getCfg() : {};
const rpCfg = (typeof getRpCfg === "function") ? getRpCfg() : null;
const viewContext = (typeof RP_SCENEIMG.framingContext === "function")
  ? RP_SCENEIMG.framingContext(promptScene, {appearance, excerpt,
      history: getHistSafe(k), historyIndex: (getHistSafe(k) || []).findIndex(x => x === msg)}) : null;
let excerptText = excerpt;
try{
if(typeof RP_SCENEIMG.cleanExcerpt === "function") excerptText = RP_SCENEIMG.cleanExcerpt(excerptText, 200);
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
const url = await RP_SCENEIMG.autoSceneImage({
cfg: cfg, rpCfg: rpCfg, scene: promptScene, appearance: appearance,
excerpt: excerptText, history: getHistSafe(k), historyIndex: (getHistSafe(k) || []).findIndex(x => x === msg),
viewContext: viewContext, boundRevisionId: boundRevisionId, exclusions: exclusions,
seedKey: seedKey, styleKey: names[0] || "", classic: __sceneClassicStyle(runId, source), chatKey: k,
signal: ac ? ac.signal : undefined, timeoutMs: Number.isFinite(opts.timeoutMs) ? opts.timeoutMs : 120000,
budget: opts.budget, budgetReserved: true,
retries: (opts.retries != null) ? opts.retries : 2,
retryDelay: (opts.retryDelay != null) ? opts.retryDelay : undefined
});
/* 同聊新一次自动配图会顶掉旧的在飞请求：旧请求回来时不再挂图，避免覆盖/叠占位 */
if(!active()) return;
let stored = "";
if(url){
if(typeof window.shrinkImgForStore === "function") stored = await window.shrinkImgForStore(url);
else stored = url;
}
if(!active() || !stored) return;
const h2 = JSON.parse(JSON.stringify(getHist(k)));
let target = null;
if(mid) target = h2.find(x => x && __sceneAutoMidOf(x) === mid);
if(target && stored && typeof stored === "string" && /^(data:image\/|https:\/\/)/i.test(stored)){
const currentRevision = (typeof RP_SCENEIMG.revisionIdOf === "function") ? RP_SCENEIMG.revisionIdOf(target) : "";
if(boundRevisionId !== currentRevision || (target.scene && target.scene.img)) return;
let storedRef = stored;
try{
if(typeof RP_IMGSTORE !== "undefined" && RP_IMGSTORE && typeof RP_IMGSTORE.store === "function")
storedRef = RP_IMGSTORE.store(stored, {kind: "image", name: (target.scene && target.scene.place) ? String(target.scene.place) : "scene"});
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(!target.scene || typeof target.scene !== "object") target.scene = JSON.parse(JSON.stringify(card));
target.scene.img = storedRef;
target.scene.autoTried = 1;
if(typeof RP_SCENEIMG.bindingFor === "function") target.scene.imageBinding = RP_SCENEIMG.bindingFor(target, viewContext, "scene");
target.scene.boundRevisionId = boundRevisionId || currentRevision;
target.scene.imageStatus = "valid";
try{ if(typeof markFreshImg === "function"){ markFreshImg(stored); markFreshImg(storedRef); } }catch(e){ console.warn('[fusheng]', e && e.message || e); }
try{ if(typeof window.capChatImgs === "function") window.capChatImgs(h2); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
__saveAutoSceneHistory(k, h2, target.scene, target.mid || target.id);
}
}catch(e){ /* 失败静默：不弹错、不阻塞 */ }
finally{
if(ac && aborts[k] === ac){ try{ delete aborts[k]; }catch(e){} }
if(pending.get(k) !== owner) return;
pending.delete(k);
__setSceneAutoPending(card, false);
if(!activeToken()) return;
try{
const h3 = getHistSafe(k);
const t3 = mid ? h3.find(x => x && __sceneAutoMidOf(x) === mid) : null;
if(t3 && t3.scene) __setSceneAutoPending(t3.scene, false);
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
try{
if(typeof chatHistKey === "function" && chatHistKey() === k && typeof renderChat === "function"){
__chatRenderSig = null;
renderChat();
}
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
}
/* 发送/重生落盘后调用：扫本次新增的 AI 回复，符合开关与频率的触发自动配图。
 * fromIdx 缺省只查最后一条；opts.countTurn=false 用于重生（不重复计轮）。 */
window.autoSceneImgsAfterSend = (k, history, fromIdx, opts)=>{
try{
if(typeof RP_SCENEIMG === "undefined" || !history || !history.length) return;
if(!k || typeof CHAT === "undefined" || !CHAT || __sceneChatKey() !== k) return;
if(typeof RP_SCENEIMG.shouldAutoScene !== "function") return;
opts = opts || {};
const start = Math.max(0, (fromIdx == null) ? history.length - 1 : fromIdx);
/* 每批只选最新候选，选完才过频率/预算闸。 */
for(let i = history.length - 1; i >= start; i--){
const m = history[i];
if(!m || m.role !== "assistant" || m.ghost) continue;
/* OOC 存档是原文备份(重试仍误杀时保留), 不为它再花钱生图; 只给替换后的可见消息配图。 */
if(String(m.content || "").indexOf("【OOC") === 0) continue;
if(m.pushNote || m.stageDiv || m.ending || m.stageEnd || m.fate || m.digest) continue;
let scene = (m.scene && typeof m.scene === "object") ? m.scene : null;
if(!scene && typeof parseSceneTail === "function"){
try{ const stl = parseSceneTail(m.content || ""); if(stl && stl.card) scene = stl.card; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
if(scene) scene = __sceneMergePrev(history, i, scene);
const __autoOn = (typeof RP_SCENEIMG.sceneAutoOn === "function") ? RP_SCENEIMG.sceneAutoOn() : true;
if(!scene && __autoOn) scene = __sceneFallbackFor(history, i, opts);
if(!scene || scene.img) continue;
const mid = __sceneAutoMidOf(m);
if(!mid) continue;
if(window.__sceneAutoPending.get(k)?.mid === mid) return;
if(!RP_SCENEIMG.shouldAutoScene(k, scene, opts)) return;
const __runToken = (window.__sceneAutoSeq[k] = (window.__sceneAutoSeq[k] || 0) + 1);
if(!m.scene) m.scene = scene;
/* 进行中只用内存占位，绝不写回调用方快照。 */
__runSceneAutoImg(k, mid, scene, m, Object.assign({}, opts, {_autoToken: __runToken}));
if(typeof chatHistKey === "function" && chatHistKey() === k && typeof renderChat === "function"){
__chatRenderSig = null;
renderChat();
}
return;
}
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
};
