/* 章节模块 (www/js/app_chapter.js) 打磨回归测试
 * 2026-12-16 chapter-polish: C1/C2/C3 先红后绿断言 + 行为回归网。
 * 口径照 test_pov.js：从源码 extract 函数进 vm ctx,依赖全桩。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const SRC = fs.readFileSync(WWW + "/js/app_chapter.js", "utf8");

let pass = 0, fail = 0;
const t = (n, c)=>{ c ? pass++ : (fail++, console.log("FAIL:", n)); };
const eq = (a, b)=>JSON.stringify(a) === JSON.stringify(b);

/* 场景持久化：假时钟只替换定时器，重建 VM 模拟重载。 */
{
  const shelf = fs.readFileSync(WWW + '/js/app_shelf.js', 'utf8');
  const debounceSrc = shelf.match(/function debounce\([^]*?\n}/)[0];
  const sceneSrc = SRC.slice(SRC.indexOf('function sceneKey('), SRC.indexOf('window.toggleScenario ='));
  const disk = new Map(), writes = [], timers = new Map();
  let key = 'A', now = 0, id = 0;
  function load(){
    const ctx = vm.createContext({
      chatHistKey: ()=>key,
      localStorage: {
        getItem: k=>disk.get(k),
        setItem(k,v){ writes.push([k,v]); disk.set(k,v); }
      },
      setTimeout(fn,ms){ timers.set(++id, {fn, at:now+ms}); return id; },
      clearTimeout(i){ timers.delete(i); }
    });
    vm.runInContext(debounceSrc + '\n' + sceneSrc, ctx);
    return ctx;
  }
  function tick(ms){
    now += ms;
    for(const [i,job] of timers){
      if(job.at > now) continue;
      timers.delete(i);
      job.fn();
    }
  }
  const c = load();
  c.setSceneText('雨夜');
  tick(100);
  key = 'B';
  c.setSceneText('晴天');
  tick(300);
  t('400ms 仅 A 到期', eq(writes, [['nd_scene_A','雨夜']]));
  tick(100);
  const fresh = load();
  t('回调结束后重载 B', !timers.size && fresh.getSceneText() === '晴天');
  key = 'A';
  t('回调结束后重载 A', fresh.getSceneText() === '雨夜');

  writes.length = 0;
  fresh.setSceneText('雪');
  tick(100);
  fresh.setSceneText('雪山');
  tick(399);
  t('同键末次输入 399ms 内只更新内存', !writes.length && fresh.getSceneText() === '雪山');
  tick(1);
  t('同键仅写末值一次', !timers.size && eq(writes, [['nd_scene_A','雪山']]));
}

/* 与 test_pov.js 同款提取器 */
function extract(name){
  const pats = [
    "(?:let|const|var)\\s+"+name+"\\s*=\\s*function\\s*\\(",
    "function\\s+"+name+"\\s*\\(",
    "(?:let|const|var)\\s+"+name+"\\s*=\\s*(?:async\\s*)?\\([^)]*\\)\\s*=>",
    name+"\\s*=\\s*(?:async\\s*)?\\([^)]*\\)\\s*=>",
    "(?:let|const|var)\\s+"+name+"\\s*=\\s*\\[",
  ];
  for(const p of pats){
    const m = SRC.match(new RegExp(p));
    if(!m) continue;
    const rest = SRC.slice(m.index + m[0].length);
    if(/^\s*`/.test(rest)){
      const semi = SRC.indexOf(";", m.index);
      return SRC.slice(m.index, semi + 1);
    }
    const j = SRC.indexOf(m[0].endsWith("[") ? "[" : "{", m.index);
    let depth = 0;
    for(let k = j; k < SRC.length; k++){
      if(SRC[k] === "{" || SRC[k] === "[") depth++;
      else if(SRC[k] === "}" || SRC[k] === "]"){ depth--; if(!depth) return SRC.slice(m.index, k+1); }
    }
  }
  throw new Error("not found: " + name);
}

function mkctx(){
  const store = {};
  const els = {};
  const mkEl = (id)=> els[id] || (els[id] = {id, textContent:"", title:"", style:{}, contains:()=>false});
  const ctx = {
    console:{log(){}, warn(){}},
    localStorage:{
      getItem:k=> (k in store ? store[k] : null),
      setItem:(k,v)=>{ store[k] = String(v); },
      removeItem:k=>{ delete store[k]; },
    },
    document:{ getElementById:id=>mkEl(id), activeElement:null, body:{classList:{remove(){}}} },
    CHAT:{mode:"single", runId:"r1", name:"黛玉"},
    esc:(s)=>String(s == null ? "" : s),
    icon:()=> "",
    updateCalls:0,
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  for(const f of ["chapterKey","getChapterIdx","setChapterIdx","getSections","updateChapterBadge"])
    vm.runInContext(extract(f), ctx);
  ctx.E = (code)=>vm.runInContext(code, ctx);
  ctx.store = store; ctx.els = els;
  return ctx;
}

/* ---------- chapterKey 三种模式 (回归网) ----------
 */
{
  const c = mkctx();
  c.CHAT.mode = "group"; c.CHAT.members = ["贾宝玉","林黛玉"];
  t("K1 群聊 key 成员排序", c.E("chapterKey()") === "nd_chapter_group_r1_林黛玉_贾宝玉");
  c.CHAT.mode = "traverse"; c.CHAT.travId = "t7";
  t("K2 穿越 key", c.E("chapterKey()") === "nd_chapter_trav_t7");
  c.CHAT.mode = "single";
  t("K3 单聊 key", c.E("chapterKey()") === "nd_chapter_r1_黛玉");
}

/* ---------- setChapterIdx 存储语义 (回归网, 2026-12-16 口径) ---------- */
{
  const c = mkctx();
  c.E("setChapterIdx(3)");
  t("S1 锁章存字符串", c.store["nd_chapter_r1_黛玉"] === "3" && c.E("getChapterIdx()") === 3);
  c.E("setChapterIdx(-2)");
  t("S2 全书综合显式存 -2", c.store["nd_chapter_r1_黛玉"] === "-2" && c.E("getChapterIdx()") === -2);
  c.E("setChapterIdx(-1)");
  t("S3 默认=删键", !("nd_chapter_r1_黛玉" in c.store) && c.E("getChapterIdx()") === -1);
  t("S4 缺键返回 -1", c.E("getChapterIdx()") === -1);
}

/* ---------- 徽章文案 (回归网, getSections 依赖 __DATA__) ---------- */
{
  const c = mkctx();
  c.__DATA__ = {runs:{r1:{sections:[{title:"入都"},{title:"葫芦案"}]}}};
  c.E("setChapterIdx(-2)");
  t("B1 全书徽标", c.els["chapter_badge"].textContent === "全书");
  c.E("setChapterIdx(0)");
  t("B2 第1章徽标", c.els["chapter_badge"].textContent === "第1章" && c.els["chapter_hbadge"].title === "入都");
  c.E("setChapterIdx(-1)");
  t("B3 默认无徽标文案", c.els["chapter_badge"].textContent === "");
}

/* ---------- C1: 坏值不得逃逸成 NaN ---------- */
{
  const c = mkctx();
  c.store["nd_chapter_r1_黛玉"] = "abc";
  t("C1a 非数字坏值归 -1(默认章),不得返回 NaN", c.E("getChapterIdx()") === -1);
  c.store["nd_chapter_r1_黛玉"] = "";
  t("C1b 空串归 -1", c.E("getChapterIdx()") === -1);
  c.store["nd_chapter_r1_黛玉"] = "1x";
  t("C1c 混脏后缀按数字读(保守: 解析失败才归一)", c.E("getChapterIdx()") === 1);
  // NaN 传染下游实证: 徽章文案不得出现 "NaN"
  c.__DATA__ = {runs:{r1:{sections:[{title:"入都"}]}}};
  c.store["nd_chapter_r1_黛玉"] = "abc";
  c.E("updateChapterBadge()");
  t("C1d 坏值下徽标无 NaN", !String(c.els["chapter_badge"].textContent).includes("NaN")
    && !String(c.els["chapter_hbadge"].textContent || "").includes("NaN"));
}

/* ---------- C2: 清空大纲不得抹掉 plot 其它字段 ---------- */
{
  const c = mkctx();
  let saved = null, edited = 0, confirmed = false;
  c.getPlot = ()=> ({outline:"原大纲", updatedAt: 111, beats:[{id:"b1"}], pinned:true});
  c.savePlot = (p)=>{ saved = p; };
  c.plotEditor = ()=>{ edited++; };
  c.uiConfirm = async ()=>{ confirmed = true; return true; };
  vm.runInContext(extract("plotClearOutline").replace(/^plotClearOutline/, "window.plotClearOutline"), c);
  (async ()=>{
    await c.E("plotClearOutline()");
    t("C2a 确认后执行清空", confirmed === true && edited === 1);
    t("C2b 大纲已清空且 updatedAt 刷新", saved && saved.outline === "" && saved.updatedAt > 111);
    t("C2c 未知字段不丢(合并写回)", saved && eq(saved.beats, [{id:"b1"}]) && saved.pinned === true);
    // 取消路径
    saved = null; edited = 0;
    c.uiConfirm = async ()=> false;
    await c.E("plotClearOutline()");
    t("C2d 取消则一字不写", saved === null && edited === 0);

    /* ---------- C3: clearChat 存储抛错不得截断清理链 ---------- */
    {
      const c2 = mkctx();
      let memCleared = 0, rendered = 0, storeDel = 0;
      c2.chatHistKey = ()=> "nd_chat_r1_黛玉";
      c2.RP_MEM = {clear: ()=>{ memCleared++; }};
      c2.RP_STORE = {removeItemAsync: ()=>{ storeDel++; return Promise.resolve(); }};
      c2.renderChat = ()=>{ rendered++; };
      c2.uiConfirm = async ()=> true;
      c2.store["nd_chat_r1_黛玉"] = "[...]";
      vm.runInContext(extract("clearChat").replace(/^clearChat/, "window.clearChat"), c2);
      let threw = false;
      try{ await c2.E("clearChat()"); }catch(e){ threw = true; }
      t("C3a 正常路径全链执行", !threw && memCleared === 1 && rendered === 1 && storeDel === 1);
    }
    {
      const c3 = mkctx();
      let memCleared = 0, rendered = 0, storeDel = 0;
      c3.chatHistKey = ()=> "nd_chat_r1_黛玉";
      c3.RP_MEM = {clear: ()=>{ memCleared++; }};
      c3.RP_STORE = {removeItemAsync: ()=>{ storeDel++; return Promise.resolve(); }};
      c3.renderChat = ()=>{ rendered++; };
      c3.uiConfirm = async ()=> true;
      c3.store["nd_chat_r1_黛玉"] = "[...]";
      const realRemove = c3.localStorage.removeItem;
      c3.localStorage.removeItem = (k)=>{ if(k === "nd_chat_r1_黛玉") throw new Error("SecurityError: localStorage disabled"); realRemove(k); };
      vm.runInContext(extract("clearChat").replace(/^clearChat/, "window.clearChat"), c3);
      let threw = false;
      try{ await c3.E("clearChat()"); }catch(e){ threw = true; }
      t("C3b removeItem 抛错不炸 Promise", threw === false);
      t("C3c 抛错后仍清内存并渲染", memCleared === 1 && rendered === 1 && storeDel === 1);
    }

    /* ---------- C4: plotSave 写失败不得离开编辑页(草稿随页面销毁=数据丢失) ---------- */
    {
      const c4 = mkctx();
      let store4 = {}, backs = 0, quota = false;
      c4.$ = (id)=> id === "#p_outline" ? {value:"  新写的大纲  "} : null;
      c4.getPlot = ()=>{ try{ return JSON.parse(store4["nd_plot_r1_黛玉"]) || null; }catch(e){ return null; } };
      /* 复刻真 savePlot(app_plotline.js:10)的吞错语义: 只 toast 不 rethrow、无返回值 */
      c4.savePlot = (p)=>{ try{ if(quota) throw new Error("QuotaExceeded"); store4["nd_plot_r1_黛玉"] = JSON.stringify(p); }catch(e){ /* 真 savePlot 只 toast 吞错 */ } };
      c4.plotGoBack = ()=>{ backs++; };
      vm.runInContext(extract("plotSave").replace(/^plotSave/, "window.plotSave"), c4);
      quota = true;
      let b0 = backs;
      c4.E("plotSave()");
      t("C4a 配额满写入失败: 留在编辑页, 不销毁草稿", backs === b0 && !("nd_plot_r1_黛玉" in store4));
      quota = false;
      b0 = backs;
      c4.E("plotSave()");
      t("C4b 写成功: 正常离页(回归网)", backs === b0 + 1 && c4.getPlot().outline === "新写的大纲");
      // 清空为空串也要能正常保存离页, 不得被回读校验误拦
      c4.$ = (id)=> ({value:"   "});
      b0 = backs;
      c4.E("plotSave()");
      t("C4c 清空为空串保存成功仍离页", backs === b0 + 1 && c4.getPlot().outline === "");
    }

    /* ---------- C6: loadPov 坏字段不得透传 ---------- */
    {
      const c6 = mkctx();
      for(const f of ["POVS","PERSONS","povStoreKey","loadPov"]) vm.runInContext(extract(f), c6);
      c6.store["nd_pov_r1_黛玉"] = JSON.stringify({pov:"bogus", person:"weird"});
      c6.E("loadPov()");
      t("C6a 非法 pov/person 归默认(白名单)", c6.CHAT.pov === "player" && c6.CHAT.person === "second");
      c6.store["nd_pov_r1_黛玉"] = JSON.stringify({pov:"char", person:"first"});
      c6.E("loadPov()");
      t("C6b 合法值原样保留(回归网)", c6.CHAT.pov === "char" && c6.CHAT.person === "first");
      c6.store["nd_pov_r1_黛玉"] = "{bad json";
      let threw6 = false;
      try{ c6.E("loadPov()"); }catch(e){ threw6 = true; }
      t("C6c 坏 JSON 不炸且归默认", !threw6 && c6.CHAT.pov === "player" && c6.CHAT.person === "second");
      delete c6.store["nd_pov_r1_黛玉"];
      c6.CHAT.pov = "char"; c6.CHAT.person = "third";
      c6.E("loadPov()");
      t("C6d 缺键回落默认(与旧语义一致)", c6.CHAT.pov === "player" && c6.CHAT.person === "second");
    }

    console.log(`\n${pass} pass, ${fail} fail`);
    process.exit(fail ? 1 : 0);
  })();
}
