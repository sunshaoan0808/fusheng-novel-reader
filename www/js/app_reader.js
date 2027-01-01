/* 浮生 · app 分段 23：原著阅读器 + 书架上传（2026-12-03 新增，非迁移）。
 * 书架一期：内置原著（data/original_<runId>.js）与用户上传作品（IndexedDB，
 * 见 rp/original_store.js）统一从这里读；上传即存书架，蒸馏/续跑从书架调用。
 * 阅读进度 nd_read_prog_v1{bookId:{ch,ratio}}、字号 nd_read_fs，都存 localStorage。 */
let RD = {bookId: null, title: "", data: null, ch: 0, back: null};
let __rdScrollBound = false;
let __rdActive = false; /* 阅读器打开中才允许滚动保存进度；退出后其它页面滚动不得覆写 */
let __rdAutoBgmLastKey = "";

/* 阅读/原著共读自动配乐（仅无曲目时）：清理书名/章名/正文，截取前 800 字，不把全本塞进事件。 */
function readerAutoBgmText(raw){
  let s = String(raw == null ? "" : raw);
  s = s.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, " ");
  s = s.replace(/<script\b[^>]*>[\s\S]*$/gi, " ");
  s = s.replace(/<\/(?:script|style)\s*>/gi, " ");
  s = s.replace(/<\/?[a-zA-Z][^>]*>/g, " ");
  s = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, " ");
  s = s.replace(/\s+/g, " ").trim();
  return s.slice(0, 800);
}
function readerAutoBgmFingerprint(s){
  let h = 5381;
  for(let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36) + ":" + s.length;
}
function readerAutoBgm(text, chapterKey){
  try{
    if(typeof RP_BGM_AUTO === "undefined" || !RP_BGM_AUTO) return false;
    if(typeof RP_BGM === "undefined" || !RP_BGM) return false;
    if(!(typeof window !== "undefined" && window && typeof window.dispatchEvent === "function" &&
         typeof CustomEvent === "function")) return false;
    let cfg = null;
    if(typeof RP_BGM_AUTO.loadAutoCfg === "function"){
      cfg = RP_BGM_AUTO.loadAutoCfg();
      if(cfg && cfg.enabled === false) return false;
    }
    if(typeof RP_BGM.loadState === "function" && typeof RP_BGM.currentTrack === "function"){
      const cur = RP_BGM.currentTrack(RP_BGM.loadState());
      if(cur && (cur.id || cur.title)) return false;
    }
    if(typeof RP_BGM_AUTO.isLocked === "function" && RP_BGM_AUTO.isLocked("reader_auto")) return false;
    const clean = readerAutoBgmText(text);
    if(!clean) return false;
    const key = String(chapterKey == null ? "" : chapterKey) + "|" + readerAutoBgmFingerprint(clean);
    if(key === __rdAutoBgmLastKey) return false;
    window.dispatchEvent(new CustomEvent("fs:bgm-choice", {
      detail: {scope: "reader_auto", fallback: true, text: clean}
    }));
    __rdAutoBgmLastKey = key;
    return true;
  }catch(e){
    try{ console.warn('[fusheng]', e && e.message || e); }catch(_e){}
    return false;
  }
}
window.readerAutoBgm = readerAutoBgm;
/* 开卷序号：每次 openReader/rdExit 都递增。迟到的 ensure 回调、排队的落点
 * 定时器发现序号已变即作废，不再往当前视图写东西（同书重开也能踢掉旧请求）。 */
let __rdOpenSeq = 0;

/* 编码自适应解码：先按 UTF-8 严格解码，失败回退 GB18030（覆盖 GBK）。
 * 写死 utf-8 读 GBK 文件必乱码，且乱码后分章正则命中不了、整本退化成硬切块。 */
function rdDecodeText(buf){
  try{ return new TextDecoder("utf-8", {fatal: true}).decode(buf); }
  catch(e){ return new TextDecoder("gb18030").decode(buf); }
}

function rdProg(){
  try{
    const p = JSON.parse(localStorage.getItem("nd_read_prog_v1") ?? "{}");
    /* 合法 JSON 但不是普通对象(标量/数组/null)时按空表处理：
     * 直接往标量挂属性在 sloppy 模式下静默失败，整本进度会永久丢。 */
    return (p && typeof p === "object" && !Array.isArray(p)) ? p : {};
  }catch(e){ return null; } /* 未能读取原表，不等于首次使用 */
}
function rdPosition(){
  const max = Math.max(1, document.documentElement.scrollHeight - innerHeight);
  return {ch: RD.ch, ratio: RD.pendingRatio || Math.min(1, Math.max(0, scrollY / max))};
}
function rdSaveProg(position){
  if(!RD.bookId || !RD.data || (!position && RD.pendingRatio)) return false;
  position = position || rdPosition();
  const all = rdProg();
  if(all){
    all[RD.bookId] = position;
    try{ localStorage.setItem("nd_read_prog_v1", JSON.stringify(all)); return true; }
    catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
  if(!RD.saveWarned){
    RD.saveWarned = true;
    if(typeof rpToast === "function") rpToast("阅读进度未保存，请检查本地存储");
  }
  return false;
}
function rdFs(){
  if(RD.fontSize != null) return RD.fontSize;
  try{
    const v = parseInt(localStorage.getItem("nd_read_fs") || "18", 10);
    return isNaN(v) ? 18 : Math.min(22, Math.max(14, v));
  }catch(e){ return 18; }
}
window.rdSetFs = (d)=>{
  const v = Math.min(22, Math.max(14, rdFs() + d));
  RD.fontSize = v;
  try{ localStorage.setItem("nd_read_fs", String(v)); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  const el = document.getElementById("rd_body");
  if(el) el.style.fontSize = "calc(" + v + "px * var(--fs))";
  if(typeof rdChromeSync === "function") rdChromeSync();
};

/* 书详情页「读原著」入口：back 需回到对应 run 详情，抽成全局函数供横幅按钮调用 */
window.openReaderFromRun = (bookId, runId)=>{ openReader(bookId, ()=>openRun(runId)); };

/* ---------- 阅读器浮动 chrome（顶/底浮动条）：进场短暂显示后淡出，
 * 点正文切换显隐，下滚隐藏、上滚短暂唤回。显隐只切 body.rd-chrome-off 类，
 * 与进度保存的滚动监听各走各的（保存在 rdRenderChapter 里那个 400ms 防抖）。 */
let __rdChromeTimer = 0;
function rdChromeShow(){
  document.body.classList.remove("rd-chrome-off");
  clearTimeout(__rdChromeTimer);
  __rdChromeTimer = setTimeout(rdChromeHide, 2600);
}
function rdChromeHide(){
  clearTimeout(__rdChromeTimer);
  if(__rdActive) document.body.classList.add("rd-chrome-off");
}
function rdChromeToggle(){
  if(document.body.classList.contains("rd-chrome-off")) rdChromeShow();
  else rdChromeHide();
}
/* 底部进度文案与总进度线：本章 % 按整页滚动比（本页即本章），总进度按章序折算 */
function rdChromeSync(){
  const el = document.getElementById("rd_prog");
  if(!el || !RD.data) return;
  const max = Math.max(1, document.documentElement.scrollHeight - innerHeight);
  const ratio = Math.min(1, Math.max(0, scrollY / max));
  el.textContent = `第 ${RD.ch + 1}/${RD.data.chapters.length} 章 · 本章 ${Math.round(ratio * 100)}%`;
  const tot = document.getElementById("rd_totbar");
  if(tot) tot.style.transform = "scaleX(" + ((RD.ch + ratio) / RD.data.chapters.length) + ")";
}
/* 点正文（非交互元素）切换 chrome 显隐；只绑一次，阅读器不在场时直接放行 */
let __rdTapBound = false;
function rdBindTap(){
  if(__rdTapBound) return;
  __rdTapBound = true;
  document.addEventListener("click", (e)=>{
    if(!__rdActive || !document.getElementById("rd_body")) return;
    if(e.target.closest("button, a, input, select, textarea, .rd-bar, .rd-chitem")) return;
    rdChromeToggle();
  });
}

/* 退出阅读器：先存好当前进度，再关掉滚动保存，作废在飞的开卷/落点，最后走返回动作 */
function rdExit(){
  /* 正文不在屏（目录页/共读页）时不存：那时 scrollY 是目录位置，存了会覆写正文进度 */
  if(document.getElementById("rd_body")) rdSaveProg();
  __rdActive = false;
  __rdOpenSeq++;           /* 作废迟到的 ensure 回调 */
  __rdLandSeq++;           /* 作废已排队的程序化落点/校正滚动 */
  clearTimeout(__rdChromeTimer);
  document.body.classList.remove("readermode", "rd-chrome-off");
  (RD.back || showRuns)();
}
window.rdExit = rdExit;
/* chapter 可选：共读页跳回原著本章时传入章序；不传则沿用阅读进度。 */
window.openReader = (bookId, back, chapter)=>{
  const wantCh = Number.isInteger(chapter) ? chapter : null;
  const seq = ++__rdOpenSeq;
  __rdLandSeq++;
  RD = {bookId: bookId, title: "", data: null, ch: 0, back: back || (()=>showRuns())};
  __rdActive = true;
  document.body.classList.add("readermode");
  document.body.classList.remove("rd-chrome-off");
  __backAction = ()=>{ rdExit(); };
  titleEl.textContent = "原著";
  subEl.textContent = "加载中…";
  view.innerHTML = `<div class="empty">正在打开原著…</div>`;
  window.scrollTo(0, 0);
  RP_ORIG.ensure(bookId).then((data)=>{
    if(seq !== __rdOpenSeq || RD.bookId !== bookId) return;
    /* 空/坏 chapters 与无书同路：空白 txt 上传后 splitChapters 返回 []，
     * 旧代码会停在"正在打开"死页或报误导的"打开失败"，这里给可读的空态+返回。 */
    if(!data || !Array.isArray(data.chapters) || !data.chapters.length){ view.innerHTML = `<div class="empty">这本书没有可读的原著<br><button class="btn ghost" style="margin-top:12px" onclick="rdExit()">${icon("back")} 返回</button></div>`; return; }
    RD.data = data; RD.title = data.title || "";
    const prog = (rdProg() || {})[bookId];
    /* 持久化进度逐字段清洗：ch 必须是非负整数章序，ratio 必须是 [0,1] 有限数，
     * 坏值退回章首，不让阅读器停在死页或产生 NaN 落点。 */
    let savedCh = 0, savedRatio = 0;
    if(prog && typeof prog === "object"){
      if(Number.isInteger(prog.ch) && prog.ch >= 0 && prog.ch < data.chapters.length) savedCh = prog.ch;
      if(typeof prog.ratio === "number" && Number.isFinite(prog.ratio)) savedRatio = Math.min(1, Math.max(0, prog.ratio));
    }
    const fromChapter = wantCh != null && wantCh >= 0 && wantCh < data.chapters.length;
    RD.ch = fromChapter ? wantCh : savedCh;
    rdRenderChapter(fromChapter ? 0 : savedRatio);
  }).catch((e)=>{
    if(seq !== __rdOpenSeq || RD.bookId !== bookId) return;
    view.innerHTML = `<div class="empty">原著打开失败<br><span style="font-size:calc(12px * var(--fs))">${esc(e.message || String(e))}</span><br><button class="btn ghost" style="margin-top:12px" onclick="rdExit()">${icon("back")} 返回</button></div>`;
  });
};

/* 章内落点：单个 rAF 时字体/布局还没定型，scrollHeight 偏小，落点偏浅。
 * 改为等字体就绪（document.fonts.ready，500ms 兜底防干等）+ 双 rAF 后再落点；
 * 落点后 350ms 若用户没自己滚过、且布局定型后高度又变了，再校正一次。
 * __rdLandSeq 防迟到的定时器在切章后把新章滚动拽走。 */
let __rdLandSeq = 0;
/* 程序化落点滚动的时间戳：chrome 显隐的方向判定必须忽略它，否则落点的大幅
 * 下滚会被当成用户下滚，刚进场亮起的工具条立刻被藏掉（闪现即隐）。 */
let __rdProgScrollAt = 0;
function rdLand(ratio){
  const seq = ++__rdLandSeq;
  const targetY = ()=> Math.max(1, document.documentElement.scrollHeight - innerHeight) * ratio;
  const apply = ()=>{
    if(seq !== __rdLandSeq) return;
    __rdProgScrollAt = Date.now();
    scrollTo(0, targetY());
    RD.pendingRatio = 0;
    const landedY = scrollY;
    setTimeout(()=>{
      if(seq !== __rdLandSeq || scrollY !== landedY) return; /* 切章了或用户已自己滚过，不抢 */
      const y = targetY();
      if(Math.abs(y - scrollY) > 2){ __rdProgScrollAt = Date.now(); scrollTo(0, y); }
      /* 落点完成才开始算进场展示时长：工具条完整亮满 2.6 秒再淡出，不闪现。
       * 用户在落点期间已手动藏掉（rd-chrome-off 在）则不强行唤回。 */
      if(__rdActive && !document.body.classList.contains("rd-chrome-off")) rdChromeShow();
    }, 350);
  };
  const start = ()=>{ requestAnimationFrame(()=>requestAnimationFrame(apply)); };
  if(document.fonts && document.fonts.ready){
    let fired = false;
    const go = ()=>{ if(!fired){ fired = true; start(); } };
    document.fonts.ready.then(go);
    setTimeout(go, 500);
  }else start();
}

function rdRenderChapter(ratio){
  const data = RD.data, ch = data.chapters[RD.ch];
  if(!ch) return;
  __backAction = rdExit;
  RD.listPosition = null;
  titleEl.textContent = RD.title || "原著";
  subEl.textContent = `第 ${RD.ch + 1} / ${data.chapters.length} 章`;
  const paras = String(ch.x || "").split("\n").map(s=>s.trim()).filter(Boolean)
    .map(s=>`<p>${esc(s)}</p>`).join("");
  view.innerHTML = `
<div class="rd-page">
  <h2 class="rd-chtitle">${esc(ch.t || "")}</h2>
  <div id="rd_body" class="rd-body" style="font-size:calc(${Number(rdFs())}px * var(--fs))">` + (paras || '<p class="rd-empty">（本章无正文）</p>') + `</div>
  <div class="rd-nav">
    <button class="btn ghost rd-prev">← 上一章</button>
    <button class="btn ghost" onclick="rdChapterList()">目录</button>
    <button class="btn ghost rd-next">下一章 →</button>
  </div>
</div>
<div class="rd-bar rd-bar-top">
  <button class="rd-bbtn" onclick="rdExit()">${icon("back")} 返回</button>
  <div class="rd-btitle">${esc(RD.title || "原著")} · 第 ${RD.ch + 1} 章</div>
  <button class="rd-bbtn" onclick="rdChapterList()">${icon("books")} 目录</button>
</div>
<div class="rd-bar rd-bar-bot">
  <div class="rd-tot"><i id="rd_totbar"></i></div>
  <button class="rd-bbtn rd-prev">← 上一章</button>
  <div class="rd-prog" id="rd_prog"></div>
  <span class="rd-fs"><button class="rd-bbtn" onclick="rdSetFs(-1)">A-</button><button class="rd-bbtn" onclick="rdSetFs(1)">A+</button></span>
  <button class="rd-bbtn rd-next">下一章 →</button>
</div>`;
  view.querySelectorAll(".rd-prev").forEach(b=>{ b.disabled = RD.ch <= 0; b.onclick = ()=>rdGo(RD.ch - 1); });
  view.querySelectorAll(".rd-next").forEach(b=>{ b.disabled = RD.ch >= data.chapters.length - 1; b.onclick = ()=>rdGo(RD.ch + 1); });
  if(!__rdScrollBound){
    __rdScrollBound = true;
    let t = 0;
    addEventListener("scroll", ()=>{
      if(!__rdActive || !document.getElementById("rd_body")) return;
      if(RD.pendingRatio && scrollY > 0){
        RD.pendingRatio = 0; /* 用户先滚动，撤销排队的落点 */
        __rdLandSeq++;
      }
      clearTimeout(t);
      const generation = __rdLandSeq;
      t = setTimeout(()=>{
        if(generation === __rdLandSeq && __rdActive && document.getElementById("rd_body")) rdSaveProg();
      }, 400);
    }, {passive: true});
    /* chrome 显隐与进度同步：独立监听（rAF 节流），与上面的保存防抖互不干扰。
     * 方向累计过阈值才翻转显隐，防小幅抖动来回闪；进度文案每帧顺带刷新。 */
    let lastY = scrollY, accum = 0, ticking = false;
    addEventListener("scroll", ()=>{
      if(!__rdActive || !document.getElementById("rd_body")) return;
      const y = scrollY, dy = y - lastY;
      lastY = y;
      /* 程序化落点滚动（600ms 窗口内）不参与方向判定，也不累计 */
      if(dy !== 0 && Date.now() - __rdProgScrollAt > 600){
        if((dy > 0) !== (accum > 0)) accum = 0;
        accum += dy;
        if(accum > 48){ accum = 0; rdChromeHide(); }
        else if(accum < -32){ accum = 0; rdChromeShow(); }
      }
      if(!ticking){
        ticking = true;
        requestAnimationFrame(()=>{ ticking = false; rdChromeSync(); });
      }
    }, {passive: true});
  }
  rdBindTap();
  RD.pendingRatio = ratio || 0;
  window.scrollTo(0, 0);
  if(ratio) rdLand(ratio);
  else __rdLandSeq++;
  rdChromeSync();
  rdChromeShow();
  try{
    const autoText = (RD.title || "") + "\n" + (ch.t || "") + "\n" + String(ch.x || "").slice(0, 800);
    readerAutoBgm(autoText, "reader:" + String(RD.bookId || "") + ":" + String(RD.ch));
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
window.rdGo = (i)=>{
  if(!RD.data || i < 0 || i >= RD.data.chapters.length) return;
  /* 先按旧章当前滚动位置把旧章进度存好，再切章：旧实现先 RD.ch=i 再存，
   * 旧章的 scrollY 比例会被记到新章名下（串章）。从目录点选时正文不在屏，
   * 不重复存（进目录时已存过），免得拿目录的滚动位置覆写正文进度。 */
  if(document.getElementById("rd_body")) rdSaveProg();
  RD.ch = i; rdRenderChapter(0);
};
/* 从目录回到正文：恢复进目录前那一章已存的 ratio 落点，不再恒回章首。
 * 落点前逐字段清洗（与 openReader 同一钩位规则）：持久化进度可能被旧版/
 * 篡改写成非数值或越界，直接透传会 scrollTo(0, NaN) 或甩出可滚范围。 */
function rdBackToText(){
  const p = RD.listPosition || (RD.bookId ? (rdProg() || {})[RD.bookId] : null);
  let r = 0;
  if(p && typeof p.ratio === "number" && Number.isFinite(p.ratio)) r = Math.min(1, Math.max(0, p.ratio));
  rdRenderChapter(p && p.ch === RD.ch ? r : 0);
}
window.rdBackToText = rdBackToText;
window.rdChapterList = ()=>{
  if(!RD.data || !document.getElementById("rd_body")) return;
  RD.listPosition = rdPosition(); /* 快照只属于本次开卷，不依赖持久化成功 */
  rdSaveProg(RD.listPosition);
  __rdLandSeq++;
  __backAction = ()=>rdBackToText();
  titleEl.textContent = RD.title || "原著";
  subEl.textContent = `共 ${RD.data.chapters.length} 章`;
  view.innerHTML = `<div class="rd-list"><button class="back" onclick="rdBackToText()">${icon("back")} 回到正文</button>` +
    RD.data.chapters.map((c, i)=>
      `<div class="rd-chitem${i===RD.ch?" cur":""}" data-i="${i}">${esc(c.t || ("第" + (i+1) + "章"))}<span class="rd-chlen">${(c.x||"").length} 字</span></div>`).join("") +
    `<div style="height:76px"></div></div>`;
  view.querySelectorAll(".rd-chitem").forEach(el=>{
    el.addEventListener("click", ()=>{
      const i = parseInt(el.getAttribute("data-i"), 10);
      if(i === RD.ch) rdBackToText(); else rdGo(i);
    });
  });
  window.scrollTo(0, 0);
};

/* ---------- 书架上传区（showRuns 尾部拼入） ---------- */
window.uploadShelfHTML = ()=>{
  let cards = "";
  try{
    const list = (typeof RP_ORIG !== "undefined") ? RP_ORIG.registry() : [];
    cards = list.map(e=>`
<div class="bw-card upcard">
  <div class="bw-cover-default" style="cursor:pointer" title="点击阅读" onclick="openReader('${jq(e.id)}')"><img src="bg/book_cover_default.jpg" alt=""><span>${esc(e.title)}</span></div>
  <div class="bw-info">
    <div class="bw-name">${esc(e.title)}</div>
    <div class="bw-meta">上传作品 · ${e.chapters} 章 · ${Math.round((e.chars||0)/1000)} 千字</div>
    <div class="upops">
      <button class="btn ghost" onclick="event.stopPropagation();openReader('${jq(e.id)}')">阅读</button>
      <button class="btn ghost" onclick="event.stopPropagation();showStudyCoRead('${jq(e.id)}','${jq(e.title)}')">共读</button>
      <button class="btn ghost" onclick="event.stopPropagation();upCardDistill('${jq(e.id)}')">蒸馏</button>
      <button class="btn ghost" onclick="event.stopPropagation();upCardDel('${jq(e.id)}','${jq(e.title)}')">删除</button>
    </div>
  </div>
</div>`).join("");
  }catch(e){ cards = '<div class="empty">上传书目读取失败，请检查本地存储后重试</div>'; console.warn('[fusheng]', e && e.message || e); }
  return `<h2 class="sec">我的书架 · 上传与原著</h2>
<div class="upbar"><button class="btn" onclick="document.getElementById('up_file').click()">${icon("upload")} 上传作品（.txt）</button>
<span class="uphint">蒸馏也可以，不蒸馏也可以——上架就能读，助手也能读原文。</span></div>
<input type="file" id="up_file" accept=".txt" style="display:none" onchange="upShelfFile(this)">
<div class="bookwall">${cards}</div>`;
};

window.upShelfFile = (inp)=>{
  const file = inp.files && inp.files[0];
  inp.value = "";
  if(!file) return;
  const rd = new FileReader();
  rd.onerror = ()=>rpToast("读取失败：文件读不出来，换个文件再试");
  rd.onload = ()=>{
    /* 解码/分章/渲染任一环节炸掉都给反馈不静默，也不让异常冒泡出回调 */
    try{
      const text = rdDecodeText(rd.result);
      const title = file.name.replace(/\.txt$/i, "");
      let n = 0;
      try{ n = RP_ORIG.splitChapters(text).length; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
      /* 上传即入书架：先落盘保存，不需要再在「只上架/蒸馏」之间做一次性选择；
       * 后续任何一次蒸馏/续蒸直接回书架调用同一本原文。 */
      const pick = {title: title, text: text};
      window.__UP_PICK__ = pick;
      window.__UP_SAVED__ = null;
      __backAction = ()=>showRuns();
      titleEl.textContent = "上传作品";
      subEl.textContent = title;
      view.innerHTML = `<div class="card">
<div class="name">${esc(title)}</div>
<div class="st" id="up_save_state">正在保存到书架… ${text.length} 字 · 识别到 ${n} 章</div>
<div class="btnrow" style="margin-top:12px">
  <button class="btn" style="flex:1" onclick="upShelfKeep()">回书架阅读</button>
  <button class="btn" style="flex:1" onclick="upShelfDistill()">去蒸馏 / 续跑</button>
</div>
<button class="btn ghost" style="margin-top:10px" onclick="showRuns()">返回书架</button>
</div><div style="height:76px"></div>`;
      window.scrollTo(0, 0);
      window.__UP_SAVE_P__ = RP_ORIG.putUpload(title, text).then(__navGuard((rec)=>{
        window.__UP_SAVED__ = rec || { ok: true };
        window.__UP_PICK__ = {title: title, text: text, id: rec && rec.id};
        const st = document.getElementById("up_save_state");
        if(st) st.textContent = "已保存到书架：" + text.length + " 字 · 识别到 " + n + " 章；可回书架阅读，也可直接去蒸馏/续跑";
        return rec;
      })).catch((e)=>{
        window.__UP_SAVE_P__ = null;
        window.__UP_PICK__ = pick;
        const st = document.getElementById("up_save_state");
        if(st) st.textContent = "保存到书架失败：" + (e && e.message || e) + "（可返回书架重试）";
        try{ rpToast("原文保存失败：" + (e && e.message || e)); }catch(_){}
        return null;
      });
    }catch(e){
      console.warn('[fusheng]', e && e.message || e);
      rpToast("读取失败：" + (e && e.message || e));
    }
  };
  rd.readAsArrayBuffer(file);
};
/* 保存中防连点：putUpload 是异步的，旧实现把清 pick 放在成功回调里，
 * 慢盘场景连点会存出两本同名书（两条注册表记录）。改成进函数就同步收走
 * pick：第事点击无 pick 直接返回；失败时送回 pick 允许重试。
 * （不破坏迟到回调接 __navGuard 的静态审计形；闸门不能放在 guard 回调里，
 * 导航作废时回调会被丢弃，锁就永久拆不掉。） */
window.upShelfKeep = ()=>{
  const p = window.__UP_PICK__; if(!p) return;
  const done = ()=>{ window.__UP_PICK__ = null; showRuns(); };
  if(window.__UP_SAVE_P__){
    window.__UP_SAVE_P__.then(__navGuard(()=>{ if(window.__UP_SAVED__) done(); }))
      .catch((e)=>{ rpToast("保存失败：" + (e && e.message || e)); });
    return;
  }
  window.__UP_PICK__ = null;
  RP_ORIG.putUpload(p.title, p.text).then(__navGuard(()=>{ showRuns(); }))
    .catch((e)=>{ window.__UP_PICK__ = window.__UP_PICK__ || p; rpToast("保存失败：" + (e.message || e)); });
};
window.upShelfDistill = ()=>{
  const p = window.__UP_PICK__; if(!p) return;
  const go = ()=>{
    window.__UP_PICK__ = null;
    window.__PENDING_UPLOAD__ = {title: p.title, text: p.text, autoResume: true};
    setNav("distill");
  };
  if(window.__UP_SAVE_P__){
    /* 等原文真正落进书架后再去蒸馏，确保后续续跑可直接从书架取原文 */
    window.__UP_SAVE_P__.then(__navGuard(()=>{ if(window.__UP_SAVED__) go(); else { rpToast("原文还未保存到书架，仍转入蒸馏页"); go(); } }))
      .catch((e)=>{ rpToast("原文保存失败：" + (e && e.message || e)); go(); });
    return;
  }
  window.__UP_PICK__ = null;
  window.__PENDING_UPLOAD__ = {title: p.title, text: p.text, autoResume: true};
  setNav("distill");
};
window.upCardDistill = (id)=>{
  RP_ORIG.ensure(id).then(__navGuard((data)=>{
    /* 空/坏 chapters 的书没有原文可蒸:旧代码拿空字符串照样转蒸馏页,白烧一轮；
     * 与阅读入口同一口径,给反馈不转场 */
    if(!data || !Array.isArray(data.chapters) || !data.chapters.length){ rpToast("这本书没有可读的原文，请重新上传一次"); return; }
    const text = data.chapters.map(c=>(c.t || "") + "\n" + (c.x || "")).join("\n\n");
    window.__PENDING_UPLOAD__ = {title: data.title, text: text, autoResume: true};
    setNav("distill");
  })).catch((e)=>rpToast("读取失败：" + (e.message || e)));
};
window.upCardDel = async (id, title)=>{
  if(!(await uiConfirm("删除原文", "删除《" + esc(title) + "》的原文？蒸馏包不受影响。", "删除"))) return;
  const __navTok = (typeof __navToken === "function") ? __navToken() : 0;
  RP_ORIG.removeUpload(id).then(()=>{ if(typeof __navStale === "function" && __navStale(__navTok)) return; showRuns(); })
    .catch((e)=>rpToast("删除失败：" + (e.message || e)));
};
