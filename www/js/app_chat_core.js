/* 浮生 · app 分段 06：RP 聊天核心（历史读写、渲染签名）、沉浸背景、聊天壁纸/全局壁纸
 * v41 从 app.js 原样迁出（原 app.js 第 1379–1902 行，代码未改动）。经典脚本：顶层 function 仍是全局，
 * 顶层 const/let 进共享的全局词法作用域（其它脚本可按裸名访问，但不挂 window）。
 * 加载顺序见 index.html：js/app_*.js 按编号紧挨在 app.js 之前，顺序即原 app.js 内的先后。 */
/* ================= RP 聊天 (RP 引擎) ================= */
/* 书名显示名（改名只改显示名，不动 runId / novel）：聊天顶栏、切换角色等展示处统一走这里。
 * app_shelf.js 的 bookDisplayName 在首屏已加载；单测抽函数体执行时可能没有它，回落原名。 */
function chatBookName(runId, novel){
  try{ if(typeof bookDisplayName === "function") return bookDisplayName(runId, novel); }
  catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return novel;
}
const CFG_KEY = "nd_api_cfg_v1";
const RPCFG_KEY = "nd_rp_cfg_v1";
const getCfg = ()=>{ let c={}; try{ c=JSON.parse(localStorage.getItem(CFG_KEY))||{} }catch(e){ c={} }
  /* T-3(2026-12-13): 旧表单的 Key 只属于它保存时的 base；地址变过就不带旧 Key。
   * 必须在下面厂家指派覆盖之前做——指派自带 base/key，不能被旧 keyBase 误伤。 */
  try{ if(typeof RP_KEYBIND !== "undefined") c = RP_KEYBIND.scope(c); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* 多厂家用途指派覆盖 (2026-11-28): 指派优先于旧表单; 未指派的用途保持旧值。
   * 生图覆盖 imgBase/imgKey/imgModel 并切到 api 来源; TTS 只记 ttsBase/ttsKey,
   * 由 app_tts 在调用时拼路由 (不污染聊天 base/key)。 */
  try{
    if(typeof LLM!=="undefined"){
      Object.assign(c, LLM.resolve("chat"));
      const im=LLM.resolve("image"), tt=LLM.resolve("tts");
      if(c.imgSrc === "api" || (typeof LLM_ROLES !== "undefined" && LLM_ROLES.getRoles().image)){ c.imgBase=im.base; c.imgKey=im.key; c.imgModel=im.model; c.imgSrc="api"; }
      c.ttsBase=tt.base; c.ttsKey=tt.key; if(c.ttsModel || (typeof LLM_ROLES !== "undefined" && LLM_ROLES.getRoles().tts)) c.ttsModel=tt.model;
    }else if(typeof LLM_ROLES!=="undefined"){
      const ch=LLM_ROLES.resolve("chat");
      if(ch){ c.base=ch.base; c.key=ch.key; if(ch.model) c.model=ch.model; }
      const im=LLM_ROLES.resolve("image");
      if(im){ c.imgBase=im.base; c.imgKey=im.key; if(im.model) c.imgModel=im.model; c.imgSrc="api"; }
      const tt=LLM_ROLES.resolve("tts");
      if(tt){ if(tt.model) c.ttsModel=tt.model; c.ttsBase=tt.base; c.ttsKey=tt.key; }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return c; };
/* U7: 写失败要回传给调用方（返回 true/false），不能吞掉后让上层报成功 */
const saveCfg = (c)=>{ try{ localStorage.setItem(CFG_KEY, JSON.stringify(c)); if(typeof LLM!=="undefined" && !LLM.syncChat(c)) throw new Error("sync failed"); return true; }catch(e){ try{ rpToastOnce(isQuotaErr(e) ? "存储空间已满，API 配置未保存" : "API 配置保存失败"); }catch(_){ console.warn('[fusheng]', _ && _.message || _); } return false; } };
const getRpCfg = ()=> Object.assign({maxContext:32768, respTokens:2000, summaryModel:"",
  temperature:0.9, topP:1, reasoningEffort:"", ooc:true, preset:"classic", optCards:true, optCount:4, optMood:"none", optPack:"native", optEvilAdult:false, ttsAuto:false, ttsMode:"all", typewriter:true,
  worldsim:true, wsPerMsg:3, wsStepMin:30, wsWxAuto:true, wsWxEvery:5, temporal:true, leanmem:true,
  apex:true,
  /* 场景自动配图（2026-12-15）：默认开，每幕（出现场景卡就配）；mode=turns 时每 N 轮配一次 */
  sceneAuto:true, sceneAutoMode:"scene", sceneAutoEvery:3, sceneAutoMaxChat:12, sceneAutoDailyMax:30, sceneAutoFailLimit:3,
  memCycle:10, memPoolRatio:"50/30/20",
  memWindowN:60, /* Tier2 #12 新聊天记忆窗口, 默认 60 条 */
  ppaMode:"key", ppaModel:"",
  director:true, directorTier:"sentinel", directorStyle:"slowburn", directorEvery:5, directorStale:8, directorModel:"", npcCast:true,
  /* 变量更新块兼容：默认不发送（出站剥离）+ 折叠展示（聊天 UI details） */
  varBlockHide:true, varBlockFold:true,
  /* 摘要卡默认不显示；需在聊天与剧情设置打开。 */
  summaryCardShow:false}, (function(){ try{ return JSON.parse(localStorage.getItem(RPCFG_KEY)||"{}") || {}; }catch(e){ return {}; } })());
const saveRpCfg = (c)=>{ try{ localStorage.setItem(RPCFG_KEY, JSON.stringify(c)); return true; }catch(e){ try{ rpToastOnce(isQuotaErr(e) ? "存储空间已满，RP 设置未保存" : "RP 设置保存失败"); }catch(_){ console.warn('[fusheng]', _ && _.message || _); } return false; } };
/* 2026-11-23 一次性迁移: respTokens 旧默认 512 → 2000。
 * getRpCfg 是「默认值 ← 存量配置」合并, 存量用户在设置里存过整份配置,
 * 旧默认 512 会一直盖掉新默认, 字数修复对他们静默失效。
 * 只改恰好等于旧默认的值(视作从未改过); 用户自设的其它值不动。
 * 迁移标记 _migResp2000 写在配置对象内部(不新增顶层 key, 免得污染
 * 存储用量统计); 无存量配置时什么都不写 —— 默认值本来就是 2000。 */
function migrateRpCfgOnce(){
  try{
    const raw = JSON.parse(localStorage.getItem(RPCFG_KEY) || "null");
    if(!raw || raw._migResp2000) return;
    if(raw.respTokens === 512) raw.respTokens = 2000;
    raw._migResp2000 = 1;
    localStorage.setItem(RPCFG_KEY, JSON.stringify(raw));
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
migrateRpCfgOnce();
/* 2026-11-24 一次性迁移: maxContext 旧默认 8192 → 32768（蒸馏全利用复盘 D 级）。
 * 8192 时黛玉全段约 6400+ token 超出可用预算，background/relations/lore
 * 按优先级最先被丢——名义在用、实际没进 prompt。免费模型上下文 128K 起步，
 * 抬默认让低优先级段回到场上。口径同 respTokens 迁移：只改恰好等于旧默认
 * 的值（视作从未改过），用户自设的其它值不动；标记 _migCtx32k 独立于
 * _migResp2000（老用户已带 resp 标记，不能被它短路）。 */
function migrateRpCfgCtxOnce(){
  try{
    const raw = JSON.parse(localStorage.getItem(RPCFG_KEY) || "null");
    if(!raw || raw._migCtx32k) return;
    if(raw.maxContext === 8192) raw.maxContext = 32768;
    raw._migCtx32k = 1;
    localStorage.setItem(RPCFG_KEY, JSON.stringify(raw));
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
migrateRpCfgCtxOnce();
/* 2026-12-13 一次性迁移: optCards 旧默认 false → true（真机实报「还是没有剧情选项」）。
 * getRpCfg 同样被存量配置整份覆盖; 老用户哪怕从没碰过开关, 存下来的 false 也会
 * 一直盖住新默认。存储里无法回溯区分「从未改过」与「主动关掉」, 所以：
 *   - 没有 _migOptCardsOn 标记的存量 false 一律翻成 true（迁移一次）；
 *   - 迁移后用户在设置页/小助手关掉会写回 false + 标记, 之后永不再翻。
 * 标记放在配置对象内部, 与 _migResp2000/_migCtx32k 同口径; 无存量不落盘。 */
function migrateRpCfgOptCardsOnce(){
  try{
    const raw = JSON.parse(localStorage.getItem(RPCFG_KEY) || "null");
    if(!raw || raw._migOptCardsOn) return;
    if(raw.optCards === false) raw.optCards = true;
    raw._migOptCardsOn = 1;
    localStorage.setItem(RPCFG_KEY, JSON.stringify(raw));
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
migrateRpCfgOptCardsOnce();
/* 2026-12-13 一次性迁移: npcCast 旧默认 false → true（配角调度改默认开）。
 * getRpCfg 同样是「默认值 ← 存量配置」合并, 老用户在设置里存过整份配置,
 * 存下来的 false 会一直盖住新默认。存储里无法回溯区分「从没碰过开关」与
 * 「主动关掉」, 所以：
 *   - 没有 _migNpcCastOn 标记的存量 false 一律翻成 true（迁移一次）；
 *   - 迁移后用户仍可在设置页关掉; 保存会写回 false + 标记, 之后永不再翻。
 * 标记放在配置对象内部, 与 _migResp2000/_migCtx32k 同口径; 无存量不落盘。 */
function migrateRpCfgNpcCastOnce(){
  try{
    const raw = JSON.parse(localStorage.getItem(RPCFG_KEY) || "null");
    if(!raw || raw._migNpcCastOn) return;
    if(raw.npcCast === false) raw.npcCast = true;
    raw._migNpcCastOn = 1;
    localStorage.setItem(RPCFG_KEY, JSON.stringify(raw));
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
migrateRpCfgNpcCastOnce();
/* v37: 解析当前绑定的 ST 预设对象(未绑定返回 null); 传给 prompt 构建做预设组装 */
/* v43 (2026-12-06): 按聊天绑定。返回当前会话的 chatId（与 nd_temp_/nd_maxtok_
 * 同口径；群聊用成员名拼 key），不在聊天上下文时返回 null（只走全局）。 */
function stPresetChatId(){
try{
if(typeof CHAT === "undefined" || !CHAT || typeof chatKey !== "function") return null;
if(CHAT.mode === "traverse" && CHAT.travId) return "trav_" + CHAT.travId;
const nm = (CHAT.mode === "group" && CHAT.members && CHAT.members.length) ? CHAT.members.join(",") : CHAT.name;
if(!CHAT.runId || !nm) return null;
return chatKey(CHAT.runId, nm);
}catch(e){ return null; }
}
function resolveStPreset(){
try{
if(typeof RP_PRESET === "undefined") return null;
/* 本聊天覆盖优先；未设置则跟随全局 stPreset。键: nd_stpreset_<chatId> */
let id = null;
const cid = stPresetChatId();
if(cid){ try{ id = localStorage.getItem("nd_stpreset_" + cid); }catch(e){ console.warn('[fusheng]', e && e.message || e); } }
if(!id) id = getRpCfg().stPreset;
return RP_PRESET.get(id) || null;
}catch(e){ return null; }
}
const chatKey = (runId, name)=> `nd_chat_${runId}_${name}`;
/* P0-2/P0-3 修复：getHist 读失败（IO 异常/JSON 损坏）时抛错，绝不折叠成 []。
 * 调用方必须区分"读失败"与"确实无数据"：
 * - 纯展示类调用点用 getHistSafe(k)（失败当空渲染，绝不写回）；
 * - 任何"读后可能写回"的调用点必须 try/catch，失败时放弃写入并提示用户。 */
const getHist = (k)=>{
  /* v37 性能: JSON 解析缓存，挂在函数对象上（本函数被测试按源码段抽取执行，
   * 不能引用模块级变量）。渲染一轮会调 3+ 次 getHist，原先每次都全量 JSON.parse。
   * 返回浅拷贝数组：调用方 push 不会污染缓存，消息对象本身共享（字段修改与旧行为一致）。 */
  const C = getHist;
  if(!C.__cache) C.__cache = {raw:null, data:null};
  function readRaw(k){
  let raw = null;
  if(typeof RP_STORE!=="undefined" && typeof RP_STORE.getSyncStrict==="function"){
    raw = RP_STORE.getSyncStrict(k); /* 文件层持续读失败时抛错 */
  }else if(typeof RP_STORE!=="undefined"){
    if(typeof RP_STORE.getSync==="function"){ raw = RP_STORE.getSync(k); }
    else { raw = RP_STORE.cacheGet(k); }
  }
  if(raw == null){
    try{ raw = localStorage.getItem(k); }
    catch(e){ throw new Error("HIST_READ_FAIL"); }
  }
  if(raw == null){
    /* 历史已搬进 IDB（有落盘标记）但内存镜像尚未预热（冷启动竞态）：这是"还没读到"
     * 不是"无数据"。抛错让写回路径按读失败放弃，避免空数组被当成新历史覆盖 IDB 全量；
     * 纯展示路径走 getHistSafe，不受影响。warmCache 完成后同一键即可正常读到。 */
    let marked = false;
    try{ marked = typeof RP_STORE!=="undefined" && typeof RP_STORE.hasIdbMark==="function"
      && RP_STORE.hasIdbMark(k); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    if(marked) throw new Error("HIST_NOT_WARMED");
  }
  return raw;
  }
  let raw = readRaw(k);
  if(raw == null && typeof groupKey === 'function' && groupKey.legacy){
    const old = groupKey.legacy(k);
    if(old){
      raw = readRaw(old);
      if(raw != null){
        if(!Array.isArray(JSON.parse(raw))) throw new Error('HIST_INVALID');
        if(!(typeof RP_STORE !== 'undefined' && RP_STORE.setItemSync && RP_STORE.setItemSync(k,raw)))
          localStorage.setItem(k,raw);
        if(typeof RP_STORE !== 'undefined' && RP_STORE.cacheSet) RP_STORE.cacheSet(k,raw);
      }
    }
  }
  let h;
  if(raw == null){
    h = [];
  }else if(raw === C.__cache.raw && C.__cache.data){
    h = C.__cache.data;
  }else{
    try{ h = JSON.parse(raw); }
    catch(e){ throw new Error("HIST_PARSE_FAIL"); }
    if(!Array.isArray(h)) throw new Error("HIST_PARSE_FAIL");
    C.__cache = {raw: raw, data: h};
  }
  h = h.filter(m => m && typeof m === "object");
  for(const m of h) m.content = String(m.content == null ? "" : m.content);
  /* 老消息补 mid（摘要水位 msg_id 制），只新增字段。缓存命中时 mid 已补齐，
   * 不会重复触发 saveHist 全量写回（修掉展示路径误写盘的旧问题）。 */
  let dirty = false;
  for(const m of h){
    if(m && !m.mid && !m.id){
      m.mid = (typeof nextMsgId==="function") ? nextMsgId()
        : ("m" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
      dirty = true;
    }
  }
  /* 旧 history 迁移：仅在读取入口把 scene.img/cgImg 的旧 data:image 转 blobstore ref
   * （只换图字段、不动其它字段；单张失败保留原 data URL）。成功则沿用 dirty 写回；
   * 不放在备份/同步路径里，避免改写备份快照或打断同步。 */
  if(typeof RP_IMGSTORE !== "undefined" && RP_IMGSTORE && typeof RP_IMGSTORE.migrateHistory === "function"){
    try{
      const __mig = RP_IMGSTORE.migrateHistory(h);
      if(__mig && __mig.changed) dirty = true;
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
  if(dirty) saveHist(k, h);
  return h.slice();
};
/* 纯展示类调用：读失败当空历史渲染，调用方保证不写回 */
const getHistSafe = (k)=>{ try{ return getHist(k); }catch(e){ return []; } };
/* 配额类错误识别（Chrome 22 / Firefox 1014 / 标准名） */
function isQuotaErr(e){ return !!e && (e.code===22 || e.code===1014 ||
  e.name==="QuotaExceededError" || e.name==="NS_ERROR_DOM_QUOTA_REACHED"); }
/* 节流 toast：同一消息 10 秒内只弹一次，避免刷屏 */
let __toastOnceAt = {};
function rpToastOnce(msg){
  const now = Date.now();
  if(__toastOnceAt[msg] && now - __toastOnceAt[msg] < 10000) return;
  __toastOnceAt[msg] = now;
  try{ rpToast(msg); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
/* v37 说明: 配置类读写函数会被 tests 按源码段单独抽取执行，因此容错必须
 * 内联在各自函数体内，不能依赖模块级 helper。 */
/* 聊天记录最多保留条数（P1-10：超出归档，归档必须可见）。
 * 常量放在 saveHist 内部：tests/test_gethist_fallback.js 按源码段提取执行，要求自包含；
 * 调用方需要上限时用返回值里的 max。
 * PF-5a：超上限的旧消息不再丢弃，追加进 nd_chatarc_<聊天键> 归档（JSON 数组），
 * 归档失败要 toast 且返回值 archivedOk=false，绝不假装归档成功。 */
const saveHist = (k,h,requireSync=false)=>{
  const MAX_KEEP = 80;
  const total = h.length;
  const over = Math.max(0, total - MAX_KEEP);
  let keptArr = over ? h.slice(-MAX_KEEP) : h;
  let dropped = over;
  /* P0-4: 先归档，归档确认成功后才允许截断主历史；归档失败/坏档时保留全量历史。 */
  let archived = 0, archivedOk = true, archiveKey = "nd_chatarc_" + k;
  if(dropped){
    const hash80 = (t)=>{
      const s = String(t == null ? "" : t);
      let x = 5381;
      for(let i = 0; i < s.length; i++) x = ((x << 5) + x + s.charCodeAt(i)) | 0;
      return (x >>> 0).toString(36);
    };
    const akey = (m)=>{
      if(!m || typeof m !== "object") return "raw:" + hash80(m);
      const mid = m.mid || m.id;
      if(mid) return "mid:" + String(mid);
      return "h:" + hash80(String(m.ts == null ? "" : m.ts) + "|" +
        String(m.role == null ? "" : m.role) + "|" +
        String(m.content == null ? "" : m.content).slice(0, 80));
    };
    let prev = null;
    try{
      const store = typeof RP_STORE !== 'undefined' && RP_STORE;
      if(store && store.getSyncStrict) prev = store.getSyncStrict(archiveKey);
      else {
        if(store && store.getSync) prev = store.getSync(archiveKey);
        if(prev == null) prev = localStorage.getItem(archiveKey);
        if(prev == null && store && (store.hasIdbMark?.(archiveKey) || store.hasFileKey?.(archiveKey))) archivedOk = false;
      }
    }catch(e){ archivedOk = false; }
    if(!archivedOk) rpToastOnce('归档读取失败，已保留原历史未截断');
    let prevArr = [];
    if(prev != null){
      try{
        const p = JSON.parse(prev);
        if(Array.isArray(p)) prevArr = p;
        else archivedOk = false;
      }catch(e){
        archivedOk = false;
        console.warn('[fusheng]', e && e.message || e);
      }
      if(!archivedOk) rpToastOnce("更早的消息归档损坏，已保留原历史未截断");
    }
    if(archivedOk){
      const seen = {};
      for(const m of prevArr) seen[akey(m)] = 1;
      const add = [];
      for(const m of h.slice(0, dropped)){
        const a = akey(m);
        if(seen[a]) continue;
        seen[a] = 1;
        add.push(m);
      }
      if(add.length){
        const merged = prevArr.concat(add);
        const arcS = JSON.stringify(merged);
        let arcSaved = false, arcSyncHandled = false;
        try{
          if(typeof RP_STORE !== "undefined" && RP_STORE &&
             typeof RP_STORE.setItemSync === "function" &&
             typeof RP_STORE.isBigKey === "function" && RP_STORE.isBigKey(archiveKey)){
            arcSyncHandled = !!RP_STORE.setItemSync(archiveKey, arcS);
            arcSaved = arcSyncHandled;
          }
        }catch(e){ arcSyncHandled = false; arcSaved = false; }
        if(!arcSaved){
          try{
            localStorage.setItem(archiveKey, arcS);
            arcSaved = true;
          }catch(e){
            archivedOk = false;
            rpToastOnce(isQuotaErr(e) ? "存储空间已满，更早的消息归档失败" : "更早的消息归档失败，旧消息未能保留");
          }
        }
        if(arcSaved){
          archived = add.length;
          try{ if(typeof RP_STORE !== "undefined" && RP_STORE){
            if(typeof RP_STORE.cacheSet === "function") RP_STORE.cacheSet(archiveKey, arcS);
            if(!arcSyncHandled && typeof RP_STORE.syncBig === "function") RP_STORE.syncBig(archiveKey, arcS);
          } }catch(e){ console.warn('[fusheng]', e && e.message || e); }
        }
      }
    }
    if(!archivedOk){
      /* 归档没成功：不截断主历史，旧消息留在原地 */
      keptArr = h;
      dropped = 0;
    }
  }
  const s = JSON.stringify(keptArr);
  /* P0-3/P0-5: localStorage 写入成功才更新解析缓存/内存镜像，失败不得显示假成功。 */
  let pending = null;
  let durableSaved = false, saveErr = null, syncHandled = false;
  try{
    if(typeof RP_STORE !== "undefined" && RP_STORE &&
       typeof RP_STORE.setItemSync === "function" &&
       typeof RP_STORE.isBigKey === "function" && RP_STORE.isBigKey(k)){
      syncHandled = !!RP_STORE.setItemSync(k, s);
      durableSaved = syncHandled;
    }
  }catch(e){ syncHandled = false; durableSaved = false; }
  if(!durableSaved && !syncHandled){
    try{
      localStorage.setItem(k, s);
      durableSaved = true;
    }catch(e){
      saveErr = e;
      rpToastOnce(isQuotaErr(e) ? "存储空间已满，聊天记录可能无法保存" : "聊天记录保存失败");
    }
  }
  if(durableSaved){
    try{
      if(typeof getHist === "function"){
        getHist.__cache = {raw: s, data: JSON.parse(s)};
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
  /* P1-10/PF-5a: 固定文案 + rpToastOnce 节流，长聊天不刷屏；归档失败已在上方单独播报 */
  if(over && archivedOk) rpToastOnce(`聊天记录最多保留 ${MAX_KEEP} 条，更早的消息已归档`);
  /* v37: 维护"最近聊天"轻量索引，避免 onResume 全量扫描解析所有聊天历史 */
  if(durableSaved){
    try{ if(typeof lastChatIndexUpdate === "function") lastChatIndexUpdate(k, keptArr, s); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
  /* P2/P0-5: 大键异步/文件层落盘。缓存只在确认落盘后才更新；
   * LS 失败但 IDB 可用时仍尝试异步落盘，由 syncBig 在确认后更新 MEM。 */
  try{
    if(typeof RP_STORE !== "undefined" && RP_STORE && durableSaved){
      if(!syncHandled){
        if(typeof RP_STORE.cacheSet === "function") RP_STORE.cacheSet(k, s);
        if(typeof RP_STORE.hasFileKey === "function" && RP_STORE.hasFileKey(k) &&
           s.length <= (RP_STORE.FILE_MIN_BYTES || 262144)){
          if(typeof RP_STORE.evictFile === "function") RP_STORE.evictFile(k);
        } else if(typeof RP_STORE.syncBig === "function"){
          RP_STORE.syncBig(k, s);
        }
      }
    } else if(!requireSync && typeof RP_STORE !== "undefined" && RP_STORE && !durableSaved &&
              typeof RP_STORE.SUPPORTED === "function" && RP_STORE.SUPPORTED() &&
              typeof RP_STORE.syncBig === "function"){
      pending = Promise.resolve(RP_STORE.syncBig(k, s, true)).then(function(ok){
        if(ok === true){
          getHist.__cache = {raw:s, data:JSON.parse(s)};
          if(typeof lastChatIndexUpdate === "function") lastChatIndexUpdate(k, keptArr, s);
        }
        return ok === true;
      });
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* B5: 聊天有写入 = 数据变脏（自动备份的 dirty 闸门用；无 B5 模块时什么都别做） */
  if(durableSaved) try{ if(typeof RP_BACKUP_AUTO !== "undefined" && RP_BACKUP_AUTO && RP_BACKUP_AUTO.markDirty) RP_BACKUP_AUTO.markDirty("chat"); }catch(e){ }
  return {kept: keptArr.length, dropped: dropped, max: MAX_KEEP, ok: durableSaved,
    pending, durableSaved: durableSaved, error: saveErr ? String(saveErr && saveErr.message || saveErr) : "",
    archived: archived, archivedOk: archivedOk, archiveKey: archiveKey};
};
let CHAT = {mode:"single", runId:null, name:null, members:[], forcedSpeaker:null};
/* P1 修复(2026-10-14): 成员名下划线双写转义, 避免 ['a_b','c'] 与 ['a','b_c'] 拼出同 key。
 * 无下划线的名字转义后不变, 老 key 保持兼容。 */
const groupKey = (runId, members)=> 'nd_group_v2:' + encodeURIComponent(JSON.stringify([String(runId),members.map(String).sort()]));
groupKey.identity = k=>String(k).startsWith('nd_group_v2:') ? JSON.parse(decodeURIComponent(k.slice('nd_group_v2:'.length))) : null;
// 连续奇数个下划线可能把分隔符分给任一侧，绝不猜测归属。
groupKey.legacy = k=>{
  const identity = groupKey.identity(k);
  if(!identity) return null;
  const [run,names] = identity;
  if(!names.length || names.some(n=>!n || /^_|_$/.test(n))) return null;
  const old = 'nd_group_' + run + '_' + names.map(n=>n.replace(/_/g,'__')).join('_');
  // 旧 runId 没有转义，遇到另一部已知作品也能匹配同一前缀时保留原件。
  const runs = typeof window !== 'undefined' && window.__DATA__ && window.__DATA__.runs;
  if(runs && Object.keys(runs).some(id=>id!==run && old.startsWith('nd_group_'+id+'_') &&
    old.slice(('nd_group_'+id+'_').length).includes('_'))) return null;
  // 旧主持记录存在时也必须与结构化身份一致，不能把另一群的正文单独搬过来。
  if(typeof RP_GROUP_HOST !== 'undefined' && RP_GROUP_HOST.keyFor){
    const value = localStorage.getItem(RP_GROUP_HOST.keyFor(old));
    if(value !== null){
      const state = JSON.parse(value);
      if(!state || state.historyKey !== old || state.runId !== run || !Array.isArray(state.members) ||
         groupKey(run,state.members.map(m=>m.name || m)) !== k) throw new Error('GROUP_LEGACY_IDENTITY');
    }
  }
  return old;
};
const chatHistKey = ()=> CHAT.mode==="group" ? groupKey(CHAT.runId, CHAT.members)
  : CHAT.mode==="traverse" ? `nd_travchat_${CHAT.travId}`
  : chatKey(CHAT.runId, CHAT.name);
let STREAM_SPEAKER = null;
let LAST_SYSTEM = "";
let LAST_STATS = null;

function allChars(){
const cards = (window.__DATA__ && window.__DATA__.rp_cards) || {};
const out = [];
try { RP_WRITER.getCustomChars().forEach(c=>out.push({runId:"custom", novel:c.novel, name:c.name})); } catch(e){ console.warn('[fusheng]', e && e.message || e); }
try { RP_CARDIMPORT.list().forEach(c=>out.push({runId:"imported", novel:c.novel, name:c.name})); } catch(e){ console.warn('[fusheng]', e && e.message || e); }
for(const r of INDEX){
const list = cards[r.run_id] || [];
if(list.length){ list.forEach(c=>out.push({runId:r.run_id, novel:r.novel, name:c.name})); }
else { const run = ((window.__DATA__||{}).runs||{})[r.run_id] || {};
(run.profiles||[]).forEach(p=>out.push({runId:r.run_id, novel:r.novel, name:p.name})); }
}
return out;
}
/* ===== 沉浸式聊天背景（CreatorSkin 式场景层） ===== */
/* 背景层 HTML：bglayer 放场景图（无图时透明，露出 .chatbg 的氛围渐变兜底） */
function chatBgHTML(){
return `<div class="chatbg" id="chatbg" aria-hidden="true"><div class="bglayer" id="chatbglayer"></div><div class="bgchar" id="chatbgchar"></div><div class="bgshade"></div><div class="bgdim"></div></div>`;
}
/* L2: 背景压暗状态机（猫箱 DimBackground 的轻量版）：
   chat=正常阅读 / sheet=消息操作菜单打开（加深压暗，聚焦菜单） */
const DimState = {
cur: "chat",
set(s){
if(this.cur === s) return;
this.cur = s;
document.body.dataset.dimstate = s;
}
};
window.DimState = DimState;
/* 用户上传壁纸：按聊天存（单聊/群聊/穿越各一套），IDB 落盘 + 内存镜像保证同步读取不闪。
   dataURL 在上传时已压缩到最长边 1080px JPEG，不会撑爆存储 */
const wallStoreKey = (k = chatHistKey())=> "nd_wallpaper_" + k;
let WALL_MEM = {}; /* k -> {url, dim(0-70), blur(0-12)} */
/* P2 F-W1/F-W2 壁纸 URL 白名单（唯一入口）。允许三种形态：
 *   ① 上传图 dataURL：canvas 产出，只认 image/(jpeg|png|webp);base64,<b64>
 *   ② 随包内置图：bg/<安全文件名>
 *   ③ https 绝对地址：导入卡自带的背景图
 * 三种都不许含引号、括号、反斜杠、空白与控制字符——nd_wallpaper_* 一旦被备份恢复/本地
 * 篡改写入 `x") ... url(...)` 这种值，既不能在 <img src> 里闭合属性，也不能在 CSS url("…")
 * 里闭合引号/右括号。非法值一律当空处理（回退默认图），不做「清理后照用」。 */
const WALL_DATA_RE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
/* 内置图含 bg/ 单层图 + 主题包壁纸 assets/themes/<id>/<file>（禁 .. 目录穿越）。
 * 审计修正(2026-12-18)：与 rp/theme.js WP_URL_RE 同口径收紧——段内禁段首点/连续点/尾点，
 * 堵 `bg/../x`、`assets/themes/../cfg` 一级穿越（旧段 `[A-Za-z0-9._-]+` 会放行 `..`）。 */
const WALL_BUILTIN_RE = new RegExp("^(?:bg\\/(?![._])(?:[A-Za-z0-9_-]+(?:\\.[A-Za-z0-9_-]+)*)|assets\\/themes\\/(?![._])(?:[A-Za-z0-9_-]+(?:\\.[A-Za-z0-9_-]+)*)\\/(?![._])(?:[A-Za-z0-9_-]+(?:\\.[A-Za-z0-9_-]+)*))$");
const WALL_HTTPS_RE = /^https:\/\/[A-Za-z0-9._~:\/?#\[\]@!$&*+,;=%-]+$/;
function safeWallUrl(u){
if(u == null) return "";
const s = String(u);
if(!s || s.length > 12 * 1024 * 1024) return "";
return (WALL_DATA_RE.test(s) || WALL_BUILTIN_RE.test(s) || WALL_HTTPS_RE.test(s)) ? s : "";
}
/* 只接受上传 dataURL 的场合（壁纸本体）：纯度更高，内置图/远程图另行放行 */
function safeWallDataUrl(u){ const s = (u == null) ? "" : String(u); return WALL_DATA_RE.test(s) ? s : ""; }
/* 拼 CSS url()：值先过白名单，非法的给空串（调用方据此回退） */
function wallCssUrl(u){ const s = safeWallUrl(u); return s ? `url("${s}")` : ""; }
function wallCoverCss(u){ const s = wallCssUrl(u); return s ? (s + " center/cover") : `url("bg/chat_night.jpg") center/cover`; }
/* 兼容老版本存的纯字符串。单聊壁纸两种形态：{url} 上传图 / {wpTheme} 选用某套主题的壁纸。
 * F-W1: 两种形态统一走 data:image 白名单（旧代码对象分支只判真值，篡改后可属性逃逸）。 */
function normWall(v){
if(!v) return null;
if(typeof v === "string"){ const u = safeWallDataUrl(v); return u ? {url:u, dim:0, blur:0} : null; }
if(v && v.wpTheme) return {wpTheme:String(v.wpTheme), dim:Math.min(70, +v.dim || 0), blur:Math.min(12, +v.blur || 0)};
const u = safeWallDataUrl(v && v.url);
return u ? {url:u, dim:Math.min(70, +v.dim || 0), blur:Math.min(12, +v.blur || 0)} : null;
}
function getWallOpts(){ return normWall(WALL_MEM[chatHistKey()]); }
/* 滤镜 CSS：调暗 + 模糊，保证用户自选亮图上文字依然可读 */
function wallFilterCSS(o){
if(!o) return "";
const dim = Math.min(70, Math.max(0, +o.dim || 0));
const blur = Math.min(12, Math.max(0, +o.blur || 0));
const parts = [];
if(dim > 0) parts.push("brightness(" + (1 - dim/100).toFixed(2) + ")");
if(blur > 0) parts.push("blur(" + blur + "px)");
return parts.join(" ");
}
/* 进入聊天前预热当前字体组的字体文件：全是 font-display:swap + MB 级 woff2 子集，
 * 不预热的话历史会先以系统字体画出来、字体陆续到达再整页换字重排——真机上就是
 * 「历史闪个不停然后才显示出来」。只等当前字体组用到的家族，最多等 1 秒，
 * 超时先行进场（至多再换一次字），热启动时字体已缓存、立即返回。 */
async function warmFonts(){
try{
if(typeof document === "undefined" || !document.fonts || !document.fonts.load) return;
let fams = [];
try{
const fd = RP_THEME.fontDef(RP_THEME.getFont());
[fd.serif, fd.sans].forEach(st=>{
const ms = String(st || "").match(/"([^"]+)"/g) || [];
ms.forEach(m=>{ const f = m.replace(/"/g, ""); if(fams.indexOf(f) < 0) fams.push(f); });
});
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(!fams.length) fams = ["Noto Serif SC"];
const jobs = [];
fams.forEach(f=>{
jobs.push(document.fonts.load(`16px "${f}"`, "永字"));
jobs.push(document.fonts.load(`600 16px "${f}"`, "永字"));
jobs.push(document.fonts.load(`700 16px "${f}"`, "永字"));
});
await Promise.race([Promise.all(jobs), new Promise(r=>setTimeout(r, 1600))]);
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
/* App 启动后空闲时预热「当前字体组」：首个会话的第一次进聊天也赶得上，
 * 不必全靠进场那道门（门只等当前组，真机解码 3MB woff2 可能超过等待上限）。
 * PF-2 (2026-12-13): 以前这里遍历 5 套组全部字重，实测 6s 时多拉 6 个 woff2 / 14MB，
 * 而用户绝大多数只用一组；现在只热当前组，且只热真正会用到的字重：
 *  - 标题/正文共用的组（serif === sans，如宋体/文楷）：400 + 600 + 700；
 *  - 标题字体与系统正文混搭的组（默认/毛笔/得意）：serif 只热 600/700（正文走系统字体，400 子集用不上）。
 * 切组后由 applyFont 落地新字体族，下一次进聊天时 warmFonts() 现拉；本函数幂等可重跑。 */
function warmFontsBoot(){
try{
if(typeof document === "undefined" || !document.fonts || !document.fonts.load) return;
if(typeof RP_THEME === "undefined" || !RP_THEME.fontDef || !RP_THEME.getFont) return;
const fd = RP_THEME.fontDef(RP_THEME.getFont());
const pick = st => (String(st || "").match(/"([^"]+)"/g) || []).map(m=>m.replace(/"/g, ""));
const serifFams = pick(fd.serif);
const sansFams = pick(fd.sans);
const fullText = String(fd.serif) === String(fd.sans); /* 全文同族：正文也吃这个字体 */
const jobs = [];
serifFams.forEach(f=>{
  [600, 700].forEach(w=>{ try{ jobs.push(document.fonts.load(w + ` 16px "${f}"`, "永字")); }catch(e){ console.warn('[fusheng]', e && e.message || e); } });
  if(fullText){ try{ jobs.push(document.fonts.load(`16px "${f}"`, "永字")); }catch(e){ console.warn('[fusheng]', e && e.message || e); } }
});
if(fullText) sansFams.forEach(f=>{ try{ jobs.push(document.fonts.load(`16px "${f}"`, "永字")); }catch(e){ console.warn('[fusheng]', e && e.message || e); } });
return Promise.race([Promise.all(jobs), new Promise(r=>setTimeout(r, 1600))]);
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
/* 进聊天前预热本聊天的图片（背景图/角色立绘/消息头像）：实测（限速+CPU节流复现）——
 * 不预热时历史先画出来，背景约 1 秒后才 pop-in、立绘再晚、头像因 loading=lazy 在
 * 已滚到底的容器里只零星加载（30 个里 3 秒只到 7 个），连环浮现就是真机上的「狂闪」。
 * 这里把本聊天要用的图先加载+解码完再进场，最多等 1.2 秒，超时先行（剩余的也已在路上）。 */
async function warmChatMedia(){
try{
const urls = [];
try{ const r = resolveChatBg(); if(r && r.type === "img" && r.url) urls.push(r.url); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
try{
const names = (typeof CHAT !== "undefined" && CHAT.mode === "group") ? (CHAT.members || [])
  : ((typeof CHAT !== "undefined" && CHAT.name) ? [CHAT.name] : []);
names.slice(0, 8).forEach(n=>{
try{ const av = (typeof charAvatarUrl === "function") ? charAvatarUrl(CHAT.runId, n) : ""; if(av) urls.push(av); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
try{ const p = (typeof charPortrait === "function") ? charPortrait(CHAT.runId, n) : null; if(p && p.url) urls.push(p.url); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
});
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
const uniq = [...new Set(urls)].filter(u=>u && u.indexOf("data:") !== 0);
if(!uniq.length) return;
const jobs = uniq.map(u=>new Promise(res=>{
const im = new Image();
const done = ()=>res();
im.onload = ()=>{ if(im.decode){ im.decode().then(done, done); } else done(); };
im.onerror = done;
im.src = u;
}));
await Promise.race([Promise.all(jobs), new Promise(r=>setTimeout(r, 1200))]);
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
async function warmWallpaper(){
const k = chatHistKey();
if(k in WALL_MEM) return getWallOpts();
let v = "";
try{ if(typeof RP_STORE!=="undefined") v = await RP_STORE.getItemAsync(wallStoreKey(k)) || ""; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
try{ v = JSON.parse(v); }catch(e){ console.warn('[fusheng]', e && e.message || e);  /* 老版本存的是纯 dataURL 字符串 */ }
if(!(k in WALL_MEM)) WALL_MEM[k] = v || null; /* 预热期间有提交则以提交为准 */
return normWall(WALL_MEM[k]);
}
/* 选背景（2026-10-25 壁纸跟随主题）：单聊上传 > 背景来源层 > 角色卡/穿越自带 bg > 内置默认图。
   背景来源层由 RP_THEME.effectiveWp() 决定：自定义主题的壁纸 / 自定义模式的全局上传图 /
   当前主题自带壁纸（渐变或内置图；auto 则不介入，落到卡背景）。图片加载失败回退，绝不破图。
   预留 setChatBg(url)：以后世界状态/剧情推进可按场景切换背景 */
function resolveChatBg(){
const own = getWallOpts();
if(own && own.url) return {type:"img", url:own.url, opts:own, upload:true};
let skipSource = false;
if(own && own.wpTheme){
/* 单聊钉住某套主题的壁纸：与全局当前主题无关；选墨夜（auto）= 跳过来源层直接卡图/默认图 */
let tspec = null;
try{ if(typeof RP_THEME !== "undefined") tspec = RP_THEME.def(own.wpTheme).wp; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
let tpack = null;
try{ if(typeof RP_THEME !== "undefined" && RP_THEME.THEME_PACKS) tpack = RP_THEME.THEME_PACKS[own.wpTheme] || null; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(tpack && tpack.wall) return {type:"img", url:tpack.wall, opts:own, themePack:true};
if(tspec && tspec.kind === "gradient") return {type:"gradient", id:tspec.id, opts:own};
if(tspec && tspec.kind === "image" && tspec.url) return {type:"img", url:tspec.url, opts:own, themePack:!!tspec.pack};
if(tspec) skipSource = true;
}
let spec = null;
if(!skipSource){
try{ if(typeof RP_THEME !== "undefined") spec = RP_THEME.effectiveWp(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(!spec) spec = {kind:"upload"}; /* 无主题系统的环境（老页/测试）保持老行为：全局图即默认 */
if(spec && spec.kind === "upload"){
const g = getGlobalWallOpts();
if(g && g.url) return {type:"img", url:g.url, opts:g, upload:true};
spec = null; /* 自定义图已删除：回落当前主题壁纸 */
if(!spec){ try{ const t = RP_THEME.def(RP_THEME.get()); spec = t.custom ? {kind:"auto"} : (t.wp || {kind:"auto"}); }catch(e){ spec = {kind:"auto"}; } }
}
if(spec && spec.kind === "gradient") return {type:"gradient", id:spec.id};
if(spec && spec.kind === "image" && spec.url) return {type:"img", url:spec.url, opts:null, themePack:!!spec.pack};
}
try{
if(CHAT.mode === "traverse" && typeof RP_TRAVERSE !== "undefined"){
const trav = RP_TRAVERSE.get(CHAT.travId); if(trav && trav.bg) return {type:"img", url:trav.bg, opts:null};
}else if(CHAT.name && typeof allChars === "function"){
const c = (allChars() || []).find(x => x.runId === CHAT.runId && x.name === CHAT.name);
if(c && c.bg) return {type:"img", url:c.bg, opts:null};
}
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
return {type:"img", url:"bg/chat_night.jpg", opts:null};
}
function pickChatBgURL(){
const r = resolveChatBg();
return r.type === "img" ? r.url : "";
}
function paintChatBg(){
const layer = document.getElementById("chatbglayer");
if(!layer) return;
const r = resolveChatBg();
window.__BG_FROM_UPLOAD__ = !!r.upload; /* 立绘叠加层据此判断：最终背景是用户图就不叠 */
if(r.type === "gradient"){
let css = "";
try{ css = RP_THEME.WP_GRADIENTS[r.id].css; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
layer.style.backgroundImage = css || "";
layer.style.filter = wallFilterCSS(r.opts || {});
clearBarColors();
/* 渐变背景不叠立绘：清掉上一张图背景留下的立绘层，免得切过来还挂着 */
try{ const cel = document.getElementById("chatbgchar");
if(cel){ cel.dataset.url = ""; cel.dataset.mood = "neutral"; cel.style.backgroundImage = ""; cel.classList.remove("on");
const bg = cel.parentNode; if(bg && bg.classList) bg.classList.remove("has-por"); } }catch(e){ console.warn('[fusheng]', e && e.message || e); }
return;
}
const url = r.url;
const filter = wallFilterCSS(r.opts || {});
const probe = new Image();
probe.onload = ()=>{
  layer.style.backgroundImage = wallCssUrl(url); layer.style.filter = filter;
  if(r.themePack){
    /* 主题包壁纸：三栏跟随主题色板（不采样篡改明暗极性），也不叠角色立绘 */
    clearBarColors();
  }else{
    /* 壁纸采样会在 CPU x6 下触发 canvas 缩放与 getImageData；让首帧先落屏，且丢弃已切换壁纸的旧回调。 */
    const sample = ()=>{ try{ if(resolveChatBg().url !== url) return; sampleBarColors(probe); }catch(e){ console.warn('[fusheng]', e && e.message || e); } };
    if(typeof requestAnimationFrame === "function") requestAnimationFrame(()=>requestAnimationFrame(sample));
    else setTimeout(sample, 60);
  }
};
probe.onerror = ()=>{ layer.style.backgroundImage = ""; layer.style.filter = ""; clearBarColors(); };
probe.src = url;
if(!r.themePack){ try{ paintChatPortrait(); }catch(e){ console.warn('[fusheng]', e && e.message || e); } } /* v42: 山水底图上叠角色立绘（主题包壁纸不叠） */
}
/* 三栏跟随背景色：从聊天背景图采样平均色，写成 CSS 变量给顶栏/世界条/底栏用。
   用户上传纯色壁纸换"背景色"时，三栏同步变色，不再是写死的深色。
   跨域图片会污染 canvas → getImageData 抛错 → try/catch 回退默认深色。 */
function sampleBarColors(img){
try{
const c = document.createElement("canvas"); c.width = c.height = 24;
const x = c.getContext("2d", {willReadFrequently:true});
x.drawImage(img, 0, 0, 24, 24);
const d = x.getImageData(0, 0, 24, 24).data;
let r = 0, g = 0, b = 0, m = 0;
for(let i = 0; i < d.length; i += 16){ r += d[i]; g += d[i+1]; b += d[i+2]; m++; }
r = Math.round(r/m); g = Math.round(g/m); b = Math.round(b/m);
const st = document.body.style;
st.setProperty("--barbg-head", "rgba(" + r + "," + g + "," + b + ",.58)");
st.setProperty("--barbg-bar", "rgba(" + r + "," + g + "," + b + ",.78)");
st.setProperty("--barbg-solid", "rgba(" + r + "," + g + "," + b + ",.94)");
/* 浅色背景时三栏文字转深色（body.bars-light），否则浅色字看不清 */
const lum = (0.299*r + 0.587*g + 0.114*b) / 255;
document.body.classList.toggle("bars-light", lum > 0.6);
document.body.classList.remove("bars-themed-light"); /* 已有采样色，交回 bars-light 判断 */
}catch(e){ clearBarColors(); }
}
function clearBarColors(){
try{
const st = document.body.style;
st.removeProperty("--barbg-head"); st.removeProperty("--barbg-bar"); st.removeProperty("--barbg-solid");
document.body.classList.remove("bars-light");
/* P0-1: 无采样色（渐变壁纸/图失败）时底栏落回 --nav-bg；浅色主题下挂 bars-themed-light，
 * 让 .cb-tool 转深字（暖米字压浅纸面不可见）。深色主题不挂，保持亮字。 */
const __light = document.documentElement.getAttribute("data-light") === "1";
document.body.classList.toggle("bars-themed-light", __light);
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
window.setChatBg = (url)=>{
const layer = document.getElementById("chatbglayer");
if(layer) layer.style.backgroundImage = wallCssUrl(url);
};
/* ============ 聊天壁纸（上传 / 恢复默认） ============ */
window.wallpaperEditor = (storeId)=>{
_wallStore = (storeId === "global") ? "global" : "chat";
const S = _wallStores[_wallStore];
/* 每次挂载的返回动作都是独立身份，离开子页或重开编辑器也会使旧回调过期。 */
__backAction = ()=>S.back();
document.body.classList.remove("chatmode","immersive"); /* P2-1: 切页同时清 immersive, 不留残 */
titleEl.innerHTML = S.title; subEl.textContent = S.sub;
const o = S.get(), cur = o && o.url;
const dim = o ? o.dim : 0, blur = o ? o.blur : 0;
/* 全局编辑器多一张「背景来源」卡：跟随主题 / 自定义壁纸 二选一（单聊编辑器不显示，单聊图永远最优先） */
let srcCard = "";
if(_wallStore === "global" && typeof RP_THEME !== "undefined"){
try{
const eff = RP_THEME.effectiveWp();
const t = RP_THEME.def(RP_THEME.get());
const isCustom = eff && eff.kind === "upload";
const srcTxt = isCustom ? "自定义壁纸（你上传的图）" : ("跟随主题「" + t.name + "」 · " + RP_THEME.wallpaperLabel(eff));
srcCard = `<div class="card"><div class="kv">背景来源：<b>${escH(srcTxt)}</b></div>
<div class="btnrow" style="margin-top:8px"><button class="btn ${isCustom ? "ghost" : ""}" onclick="bgSrcUI('theme')">跟随主题</button>${cur ? `<button class="btn ${isCustom ? "" : "ghost"}" onclick="bgSrcUI('custom')">使用自定义壁纸</button>` : ""}</div>
<div class="hint">切主题时壁纸跟着主题换；自定义壁纸只有被选用时才压过主题。</div></div>`;
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
/* 预览区三态：上传图 / 选用的主题壁纸 / 未单独设置 */
let previewHTML;
if(cur){
previewHTML = `<img id="wall_preview" src="${escH(cur)}" style="max-width:100%;border-radius:8px;filter:${wallFilterCSS(o)}" alt="当前壁纸">`;
}else if(o && o.wpTheme && typeof RP_THEME !== "undefined"){
try{
const td = RP_THEME.def(o.wpTheme), twp = td.wp || {kind:"auto"};
const sw = twp.kind === "gradient" ? RP_THEME.WP_GRADIENTS[twp.id].css : twp.kind === "image" ? wallCoverCss(twp.url) : `url("bg/chat_night.jpg") center/cover`;
previewHTML = `<div id="wall_preview" style="height:180px;border-radius:8px;background:${sw};filter:${wallFilterCSS(o)};display:flex;align-items:flex-end;justify-content:center;padding:10px"><span style="background:rgba(0,0,0,.45);color:#f2e8d5;padding:2px 10px;border-radius:99px;font-size:calc(12px * var(--fs))">当前：${escH(td.name)}主题的壁纸（${escH(RP_THEME.wallpaperLabel(twp))}）</span></div>`;
}catch(e){ previewHTML = ""; }
}
if(!previewHTML) previewHTML = `<div style="padding:24px;color:var(--ink-faint)">当前使用默认壁纸<br><span style="font-size:calc(12px * var(--fs))">上传后可调暗度和模糊</span></div>`;
/* 单聊可选主题壁纸（全局编辑器不显示：全局层走背景来源） */
let themeWpHTML = "";
if(_wallStore === "chat" && typeof RP_THEME !== "undefined"){
try{
const chips = RP_THEME.THEMES.map(t=>{
const wp = t.wp || {kind:"auto"};
const on = o && o.wpTheme === t.id;
/* 审计修正④(2026-12-18)：chip 一律用 wall-thumb 小图 + lazy/async，
 * 不并发解码全尺寸壁纸（31 个 chip × wall.webp 会集中解码 OOM）；
 * 全尺寸图只在预览区按当前选中载入一张。 */
const pk = wp.kind === "image" && typeof RP_THEME.packOf === "function" ? RP_THEME.packOf(t.id) : null;
const visual = (wp.kind === "image" && pk && pk.thumb)
  ? `<img src="${escH(pk.thumb)}" alt="" loading="lazy" decoding="async" style="width:26px;height:26px;border-radius:8px;object-fit:cover;flex:none">`
  : `<span style="width:26px;height:26px;border-radius:8px;background:${wp.kind === "gradient" ? RP_THEME.WP_GRADIENTS[wp.id].css : `url("bg/chat_night.jpg") center/cover`};flex:none"></span>`;
return `<button class="btn ${on ? "" : "ghost"}" style="display:flex;align-items:center;gap:8px" onclick="setChatWallThemeUI('${jq(t.id)}')">${visual}${escH(t.name)}壁纸</button>`;
}).join("");
themeWpHTML = `<div class="field"><label>主题壁纸（选一套主题的背景，不用上传图）</label><div class="btnrow" style="flex-wrap:wrap">${chips}</div></div>`;
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
view.innerHTML = `<button class="back" onclick="__backAction()">${icon("back")} 返回</button>
${srcCard}
<div class="card" style="text-align:center">
${previewHTML}
</div>
${themeWpHTML}
${(cur || (o && o.wpTheme)) ? `<div class="field"><label>暗度 <span id="wall_dim_v">${dim}%</span></label>
<input type="range" id="wall_dim" min="0" max="70" value="${dim}" oninput="wallOptUI()"></div>
<div class="field"><label>模糊 <span id="wall_blur_v">${blur}px</span></label>
<input type="range" id="wall_blur" min="0" max="12" value="${blur}" oninput="wallOptUI()"></div>` : ""}
<div class="btnrow">
<button class="btn" onclick="document.getElementById('wall_file').click()">上传图片</button>
${cur ? `<button class="btn ghost" onclick="clearWallpaperUI()">恢复默认</button>` : ""}
</div>
<input type="file" id="wall_file" accept="image/*" style="display:none" onchange="uploadWallpaperUI(this)">
<div class="hint">${escH(S.hint)}</div>
<div style="height:40px"></div>`;
window.scrollTo(0,0);
};
/* 串行提交同一存储键；只有持久层确认成功才更新应用缓存。 */
const _wallWrites = new Map();
function commitWall(key, makeValue, publish){
const pending = (_wallWrites.get(key) || Promise.resolve()).then(async ()=>{
  if(typeof RP_STORE === "undefined") throw new Error("Wallpaper storage unavailable");
  const value = makeValue();
  if(value === null){
    await RP_STORE.removeItemAsync(key);
    /* 部分存储后端会吞掉删除错误；拒绝把仍能读到旧值的删除当成功。 */
    if(await RP_STORE.getItemAsync(key) != null) throw new Error("Wallpaper still present after removal");
  }else{
    await RP_STORE.setItemAsync(key, JSON.stringify(value));
  }
  if(typeof publish === "function" && publish(value) === false) throw new Error("壁纸相关设置未保存");
  return true;
}).catch(e=>{ console.warn('[fusheng]', e && e.message || e); return false; });
_wallWrites.set(key, pending);
return pending.then(ok=>{ if(_wallWrites.get(key) === pending) _wallWrites.delete(key); return ok; });
}
function wallWithOpts(wall, opts){
const o = Object.assign({dim:0, blur:0}, wall, opts);
o.dim = Math.min(70, +o.dim || 0); o.blur = Math.min(12, +o.blur || 0);
return o;
}
window.saveWallpaper = (url, opts, k = chatHistKey())=>commitWall(wallStoreKey(k), ()=>{
const cur = !url && normWall(WALL_MEM[k]);
return wallWithOpts(cur && cur.wpTheme ? {wpTheme:cur.wpTheme} : {url}, opts);
}, o=>{ WALL_MEM[k] = o; });
/* 单聊选用某套主题的壁纸（不上传图也能换背景） */
window.saveWallpaperTheme = (themeId, k = chatHistKey())=>commitWall(wallStoreKey(k),
  ()=>({wpTheme:String(themeId), dim:0, blur:0}), o=>{ WALL_MEM[k] = o; });
/* 事件锁定存储范围和会话键；导航与挂载身份只守卫界面。 */
function captureWallEditor(){
const scope = _wallStore, back = __backAction;
const k = scope === "chat" ? chatHistKey() : null;
const nav = __navToken();
const file = document.getElementById("wall_file");
return {scope, k, store:_wallStores[scope], active:()=>
  !__navStale(nav) && back === __backAction && file === document.getElementById("wall_file") &&
  scope === _wallStore && (scope !== "chat" || k === chatHistKey())};
}
/* 滑杆实时预览 + 防抖落盘 */
const _wallOptTimers = new Map();
window.wallOptUI = ()=>{
const target = captureWallEditor();
const dimEl = document.getElementById("wall_dim"), blurEl = document.getElementById("wall_blur");
const dim = +dimEl.value || 0, blur = +blurEl.value || 0;
const preview = opts=>{
  dimEl.value = opts.dim; blurEl.value = opts.blur;
  document.getElementById("wall_dim_v").textContent = opts.dim + "%";
  document.getElementById("wall_blur_v").textContent = opts.blur + "px";
  const pv = document.getElementById("wall_preview");
  if(pv) pv.style.filter = wallFilterCSS(opts);
};
preview({dim, blur});
const key = target.scope === "chat" ? wallStoreKey(target.k) : GLOBAL_WALL_KEY;
clearTimeout(_wallOptTimers.get(key)?.timer);
const edit = {};
_wallOptTimers.set(key, edit);
edit.timer = setTimeout(async ()=>{
  if(_wallOptTimers.get(key) !== edit) return;
  const ok = await target.store.adjust({dim, blur}, target.k);
  if(_wallOptTimers.get(key) !== edit) return;
  _wallOptTimers.delete(key);
  if(!ok && target.active()){
    preview(target.store.get(target.k) || {dim:0, blur:0});
    rpToast("壁纸调整未保存，请重试");
  }
}, 400);
};
window.uploadWallpaperUI = (input)=>{
const f = input.files && input.files[0];
input.value = "";
if(!f) return;
if(!/^image\//.test(f.type || "")){ rpToast("请选择图片文件"); return; }
const target = captureWallEditor();
const rd = new FileReader();
rd.onload = ()=>{
const img = new Image();
img.onload = ()=>{
try{
const MAX = 1080;
let w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
if(!w || !h) throw new Error("图片尺寸异常");
const s = Math.min(1, MAX / Math.max(w, h));
w = Math.max(1, Math.round(w * s)); h = Math.max(1, Math.round(h * s));
const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
cv.getContext("2d").drawImage(img, 0, 0, w, h);
const url = cv.toDataURL("image/jpeg", 0.85);
target.store.save(url, undefined, target.k).then(ok=>{
if(!target.active()) return;
if(!ok){ rpToast("壁纸保存失败，请重试"); return; }
rpToast("壁纸已更换"); wallpaperEditor(target.scope);
});
}catch(e){ if(target.active()) rpToast("图片处理失败：" + (e && e.message || e)); }
};
img.onerror = ()=>{ if(target.active()) rpToast("图片读取失败，换一张试试"); };
img.src = rd.result;
};
rd.onerror = ()=>{ if(target.active()) rpToast("文件读取失败"); };
rd.readAsDataURL(f);
};
window.clearWallpaperUI = async ()=>{
const target = captureWallEditor();
const ok = await target.store.clear(target.k);
if(!target.active()) return;
if(!ok){ rpToast("壁纸清除失败，请重试"); return; }
rpToast("已恢复默认壁纸"); wallpaperEditor(target.scope);
};
/* ============ 全局壁纸：所有聊天的默认背景；单聊单独设置的优先 ============ */
const GLOBAL_WALL_KEY = "nd_wallpaper_global";
let GLOBAL_WALL = null, _gwLoaded = false, _gwWarm = null;
function getGlobalWallOpts(){ return normWall(GLOBAL_WALL); }
async function warmGlobalWall(){
if(_gwLoaded) return getGlobalWallOpts();
if(!_gwWarm) _gwWarm = (async ()=>{
  try{
    const raw = typeof RP_STORE !== "undefined" ? await RP_STORE.getItemAsync(GLOBAL_WALL_KEY) : null;
    if(!_gwLoaded){ GLOBAL_WALL = raw == null ? null : JSON.parse(raw); _gwLoaded = true; }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
})();
try{ await _gwWarm; }finally{ _gwWarm = null; }
return getGlobalWallOpts();
}
window.saveGlobalWallpaper = (url, opts)=>commitWall(GLOBAL_WALL_KEY, ()=>wallWithOpts({url}, opts), o=>{
/* 上传全局图时选用自定义壁纸。调整已有图不会改来源。 */
if(typeof RP_THEME!=="undefined" && RP_THEME.setBgMode("custom") !== "custom") return false;
GLOBAL_WALL = o; _gwLoaded = true;
return true;
});
window.clearGlobalWallpaper = ()=>commitWall(GLOBAL_WALL_KEY, ()=>null, ()=>{ GLOBAL_WALL = null; _gwLoaded = true; });
function adjustWall(key, get, publish, opts){
return commitWall(key, ()=>{
  const current = get();
  if(!current) throw new Error("No wallpaper to adjust");
  return wallWithOpts(current, opts);
}, publish);
}
/* 壁纸编辑器：单聊 / 全局共用一套 UI，store 决定读写与返回 */
const _wallStores = {
chat:{ title:"聊天壁纸", sub:"只换这个聊天的背景，存在本机",
  hint:"可以直接选用任意一套主题的壁纸，也可以自己上传图片（压缩到最长边 1080px 后存到本机），只影响当前聊天。单聊、群聊、穿越各用各的壁纸。图太亮看不清字时，调高暗度或加一点模糊。",
  get:(k = chatHistKey())=>normWall(WALL_MEM[k]), save:(u,o,k)=>saveWallpaper(u,o,k),
  adjust:(opts,k)=>adjustWall(wallStoreKey(k), ()=>normWall(WALL_MEM[k]), o=>{ WALL_MEM[k] = o; }, opts),
  clear:k=>commitWall(wallStoreKey(k), ()=>null, ()=>{ WALL_MEM[k] = null; }),
  back:()=>showChat() },
global:{ title:"全局壁纸", sub:"你上传的自定义壁纸，选用后才是所有聊天的默认背景",
  hint:"图片会压缩到最长边 1080px 后存到本机。聊天背景默认跟随主题；上传并选用这张自定义壁纸后，它才压过主题（某个聊天单独设过壁纸的，仍用自己的那张）。",
  get:()=>getGlobalWallOpts(), save:(u,o)=>saveGlobalWallpaper(u,o),
  adjust:opts=>adjustWall(GLOBAL_WALL_KEY, getGlobalWallOpts, o=>{ GLOBAL_WALL = o; }, opts),
  clear:()=>clearGlobalWallpaper(), back:()=>setNav("settings") }
};
let _wallStore = "chat";
window.globalWallpaperEditor = ()=>wallpaperEditor("global");
/* 单聊选用主题壁纸 */
window.setChatWallThemeUI = async (tid)=>{
const target = captureWallEditor();
if(target.scope !== "chat") return;
const ok = await saveWallpaperTheme(tid, target.k);
if(!target.active()) return;
if(!ok){ rpToast("壁纸保存失败，请重试"); return; }
try{ paintChatBg(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
wallpaperEditor("chat");
};
/* 背景来源切换：跟随主题 / 自定义壁纸（全局上传图） */
window.bgSrcUI = (m)=>{
try{
  if(typeof RP_THEME !== "undefined" && RP_THEME.setBgMode(m) !== (m === "custom" ? "custom" : "theme")){
    rpToast("背景来源保存失败，请重试"); return false;
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); rpToast("背景来源保存失败，请重试"); return false; }
try{ if(typeof CHAT !== "undefined" && CHAT && CHAT.open) paintChatBg(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
wallpaperEditor("global");
return true;
};
/* 浮生暖系 (2026-10-15): soul 卡单聊时注入暖系角色头卡 + 快捷 chips */
function applySoulWarm(){
  try{
    var v = document.getElementById("view");
    var isSoul = (typeof RP_SOUL_WARM !== "undefined") &&
      CHAT && CHAT.name && RP_SOUL_WARM.hasSoul(CHAT.runId, CHAT.name);
    if(v) v.classList.toggle("soulwarm", !!isSoul);
    if(!isSoul) return;
    var run = ((window.__DATA__ || {}).runs || {})[CHAT.runId] || {};
    var head = document.getElementById("chathead");
    if(head && !document.getElementById("sw_chead")){
      var d = document.createElement("div");
      d.id = "sw_chead";
      d.innerHTML = RP_SOUL_WARM.cheadHTML(CHAT.runId, CHAT.name, run.novel);
      head.parentNode.insertBefore(d, head.nextSibling);
    }
    var bar = document.querySelector(".chatbar");
    if(bar && !document.getElementById("sw_quick")){
      var q = document.createElement("div");
      q.id = "sw_quick";
      q.innerHTML = RP_SOUL_WARM.quickChipsHTML(CHAT.runId, CHAT.name);
      bar.parentNode.insertBefore(q, bar);
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
/* 消息操作提示（一次性）：元素挂在聊天页 .chatwrap 内（DOM 位置在场景条前），
 * CSS 绝对定位浮于正文上方、不占布局（I5）；不用挂 body 的通用 toast——那会跨页残留。
 * 挂在 view 内则随任何切页（view 重建）自然消失，只活在聊天页；沉浸时由 CSS 隐藏。 */
function showMsgToolsTip(){
if(NAV!=="chat" || !document.getElementById("chatlog")) return false;
if(document.getElementById("msgtip")) return true;
const bar = document.getElementById("scenbar");
if(!bar || !bar.parentNode) return false;
const el = document.createElement("div");
el.id = "msgtip"; el.className = "msgtip";
el.textContent = "点一下消息，可以编辑 / 复制 / 重生 / 朗读";
bar.parentNode.insertBefore(el, bar);
setTimeout(()=>{ try{ el.remove(); }catch(e){ console.warn('[fusheng]', e && e.message || e); } }, 2400);
return true;
}
if(typeof document !== 'undefined' && document.addEventListener) document.addEventListener('visibilitychange', ()=>{
  if(typeof NAV === 'undefined' || NAV !== 'chat' || CHAT.mode !== 'single' || typeof RP_RELATION_WIRE === 'undefined') return;
  if(document.hidden) RP_RELATION_WIRE.touch(CHAT.runId, CHAT.name);
  else RP_RELATION_WIRE.enter(CHAT.runId, CHAT.name, []);
});
async function showChat(){
/* 2026-12-13 底栏串页修复：本次渲染对应的导航代次。await 期间用户点了别的底栏页，
 * 后续 await 回来必须放弃，否则慢字体/壁纸完成后会把新页覆盖回聊天。 */
const __navAt = (typeof __navToken === "function") ? __navToken() : 0;
const __navGone = ()=> (typeof __navStale === "function") && __navStale(__navAt);
if(window.__scrollKeepReset) window.__scrollKeepReset();
tabs.classList.add("hidden"); /* 页签收口：从书籍页开聊直达时 #tabs 只被 chatmode CSS 压住、类没藏，退出聊天/进世界模拟编辑器会漏出来 */
/* run 数据按需加载：setNav("chat") 直达 / 会话恢复时 CHAT.runId 的数据可能还没拉 */
if(isRealRun(CHAT.runId) && !runReady(CHAT.runId) && typeof RP_LAZY !== "undefined"){
  try{ await RP_LAZY.ensureRun(CHAT.runId); }
  catch(e){ if(__navGone()) return; runLoadingFailed(e, function(){ showChat(); }); return; }
}
if(__navGone()) return;
/* PF-1: 伏笔日历/剧情大纲从首屏挪到进聊天时按需拉（记忆抽取与剧情线都要读它们），
 * 与字体预热并行，不额外串行等待。失败不阻断进聊天。 */
if(typeof RP_LAZY !== "undefined" && RP_LAZY.ensureData){
  try{ await Promise.all([RP_LAZY.ensureData("foreshadow_cal"), RP_LAZY.ensureData("char_plots")]); }
  catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
if(__navGone()) return;
await warmFonts(); /* 先把字体等回来再画历史，避免整页换字重排闪烁（与预热壁纸同理） */
if(__navGone()) return;
__backAction = ()=>exitChat();
document.body.classList.add("chatmode");
const cs = allChars();
const cfg = getCfg();
if(CHAT.mode==="group") return showGroupChat(cfg);
if(CHAT.mode==="traverse") return showTraverseChat(cfg);
if(!CHAT.name && cs.length){
const last = localStorage.getItem("nd_chat_last");
const f = cs.find(c=>`${c.runId}|${c.name}`===last) || cs[0];
CHAT = {runId:f.runId, name:f.name};
}
const run = ((window.__DATA__||{}).runs||{})[CHAT.runId] || {};
/* 非视觉副作用放到首帧后，避免偏好落盘/主动消息门控阻塞进场。 */
try{
  const _wcRun = CHAT.runId;
  /* 世界卡动态 script 解析在手机档 x6 实测可占 1.5s+ 主线程任务；图片预热同理。
   * 两者都推迟到首帧绘制后再做，不和进聊首帧抢主线程。 */
  const __afterFirstPaint = (fn)=>{
    if(typeof requestAnimationFrame === "function"){
      requestAnimationFrame(()=>requestAnimationFrame(()=>{ try{ fn(); }catch(e){ console.warn('[fusheng]', e && e.message || e); } }));
    }else if(typeof setTimeout === "function") setTimeout(fn, 60);
    else fn();
  };
  __afterFirstPaint(()=>{ warmChatMedia(); });
  __afterFirstPaint(()=>{
    if(!__navGone() && _wcRun && CHAT.runId === _wcRun) loadWorldcard(_wcRun);
  });
}catch(e){ console.warn('[fusheng]', e && e.message || e); } /* 世界卡预热：导演编排可用原著蓝图，fire-and-forget */
let memN = 0;
try{ const mst = RP_MEM.get(CHAT.runId, CHAT.name); memN = (mst && mst.short ? mst.short.length : 0); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* 壁纸两份 IDB 读并行等；聊天图片预热（解码 275KB 背景+立绘，手机档 x6 实测
 * 150-200ms 且解码任务会占主线程拖慢首帧）与世界卡脚本预热改到首帧绘制后执行。 */
await Promise.all([warmWallpaper(), warmGlobalWall()]);
if(__navGone()){ try{ if(NAV !== "chat") document.body.classList.remove("chatmode"); }catch(e){ console.warn('[fusheng]', e && e.message || e); } return; }
/* 消息操作发现性：首次进聊天提示一次"点一下消息有更多操作"（只弹一次口径不变；
 * 载体换成 showMsgToolsTip 的页内元素，不再用会跨页残留的通用 toast） */
try{
  if(!localStorage.getItem("nd_msgtools_tip")){
    localStorage.setItem("nd_msgtools_tip", "1");
    /* v41: 走提示队列，排在沉浸引导之后，不再靠固定 5.6s 错开 */
    setTimeout(()=>{ const _tip = ()=> showMsgToolsTip();
      try{ (typeof window.rpTip==="function") ? window.rpTip(_tip, 2400) : _tip(); }catch(e){ console.warn('[fusheng]', e && e.message || e); } }, 1500);
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* 转场治理（移植自主仓 feat/chat-transition-work）：进场窗口临时摘顶/底栏 backdrop-filter
 * 与背景呼吸动画，400ms 后恢复（避免毛玻璃在呼吸背景上做首帧重采样）。 */
try{
  document.body.classList.add("chat-entering");
  if(window.__chatEnterT) clearTimeout(window.__chatEnterT);
  window.__chatEnterT = setTimeout(()=>{ try{ document.body.classList.remove("chat-entering"); }catch(e){} }, 400);
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
view.innerHTML = `
${chatBgHTML()}
<div class="chathead" id="chathead">
<button class="backbtn" onclick="exitChat()">‹</button>
${avatarHTML(CHAT.runId, CHAT.name)}
<div class="chead-main"><div class="cname">${esc(CHAT.name)}<span class="aimark">AI</span>${typeof chatMoodTagHTML==="function"?chatMoodTagHTML():""}</div>
<div class="cstat">${run.novel?`<span>${esc(chatBookName(CHAT.runId, run.novel))}</span>`:""}<span id="chapter_hbadge" style="display:none;font-size:calc(11px * var(--fs));color:var(--gold);border:1px solid var(--line-soft);border-radius:999px;padding:1px 8px;cursor:pointer" onclick="chapterPicker()"></span><button onclick="toggleDrawer(false);openAlbum('${jq(CHAT.runId)}','${jq(CHAT.name)}')"><span class="mement">${icon("brain",13)} ${memN}条记忆</span>›</button></div></div>
<button class="menubtn" onclick="toggleChatSearch()" title="搜索聊天记录">${icon("search")}</button>
<button class="menubtn" onclick="toggleDrawer(true)" title="菜单">${icon("menu")}</button>
</div>
<div class="chatwrap">
${!cfg.key?`<div class="hint hint-cta" style="margin:8px 12px 0"><span class="hint-txt">还没设置对话模型，配完接着聊，Key 只存在你手机上。</span><button type="button" class="btn ghost sm" onclick="quickCfgOpen({from:'chat'})">就地配置</button></div>`:""}
<div id="ctxbar"></div>
<div id="chatsearch"></div>
<div id="chatlog" aria-label="聊天记录"></div>
<div id="scenbar" class="scenbar" data-xfade></div>
<div class="chatbar">${chatbarInner(STREAMING)}</div>
</div>
<div class="scrim" id="scrim" onclick="toggleDrawer(false)"></div>
<div class="drawer" id="drawer">
<div class="dgrid"><button class="dtile" onclick="toggleDrawer(false);openAlbum('${jq(CHAT.runId)}','${jq(CHAT.name)}')"><span class="dtile-ic" aria-hidden="true">${icon("books",20)}</span><span class="dtile-lb">记忆事件簿</span></button><button class="dtile" onclick="toggleDrawer(false);openSaves()"><span class="dtile-ic" aria-hidden="true">${icon("save",20)}</span><span class="dtile-lb">平行存档</span></button><button class="dtile" onclick="toggleDrawer(false);wallpaperEditor()"><span class="dtile-ic" aria-hidden="true">${icon("image",20)}</span><span class="dtile-lb">聊天壁纸</span></button><button class="dtile" onclick="toggleDrawer(false);showBagQuest()"><span class="dtile-ic" aria-hidden="true">${icon("bookmark",20)}</span><span class="dtile-lb">行囊任务</span></button><button class="dtile" onclick="toggleDrawer(false);newChatSameRole()"><span class="dtile-ic" aria-hidden="true">${icon("plus",20)}</span><span class="dtile-lb">开新聊天</span></button></div>
<h3>切换角色</h3>
<div class="whorow" data-xfade>
${cs.map(c=>`<button class="whoami ${c.runId===CHAT.runId&&c.name===CHAT.name?"active":""}" data-swrun="${esc(c.runId)}" data-swname="${esc(c.name)}">
${avatarHTML(c.runId, c.name, "sm")}
<div><div class="name">${esc(c.name)}</div><div class="kv">${esc(chatBookName(c.runId, c.novel))}</div></div>
</button>`).join("")}
</div>
<h3>叙事视角</h3>
${povChipsHTML()}
<h3>聊天</h3>
<button class="ditem" onclick="toggleDrawer(false);personaEditor('${jq(CHAT.runId)}','chat')">${icon("masks")} 我的人设（本次覆盖）</button>
<button class="ditem" onclick="toggleDrawer(false);charDetail('${jq(CHAT.runId)}','${jq(CHAT.name)}')">${icon("user")} 角色详情 · 档案页</button>
<button class="ditem" onclick="toggleDrawer(false);showATasks()">${icon("chart")} 分析任务</button>
<button class="ditem" onclick="toggleDrawer(false);plotEditor()">${icon("book-open")} 剧情线</button>
${chapterEntryHTML(true)}
<button class="ditem" onclick="toggleDrawer(false);loreEditor('${jq(CHAT.runId)}','chat')">${icon("bookmark")} 世界书管理</button>
<h3>AI 助手</h3>
<button class="ditem" onclick="toggleDrawer(false);openAssistant()">${icon("asst-logo")} ${(typeof asstCurName === "function") ? esc(asstCurName()) : "浮生小助手"}</button>
<button class="ditem" onclick="toggleDrawer(false);showRelManager()">${icon("users")} 关系管理</button>
${CHAT.mode!=="group" && typeof RP_EPISTEMIC!=="undefined"?`<button class="ditem" onclick="toggleDrawer(false);RP_EPISTEMIC.show()">${icon("heart")} 认知图</button>`:""}
${CHAT.mode!=="group" && typeof RP_EMOTION!=="undefined"?`<button class="ditem" onclick="toggleDrawer(false);RP_EMOTION.show()">${icon("heart")} 当前情绪</button>`:""}
<button class="ditem" onclick="toggleDrawer(false);showCardEvo()">${icon("edit")} 角色卡更新建议<span id="cardevo_badge"></span></button>
<h3>本次聊天设置</h3>
<div id="chat_model_slot"></div>
<button class="ditem" onclick="toggleDrawer(false);showChatSettings()">${icon("settings")} 聊天设置（Agent/参数/世界）</button>
${foreEntryHTML()}
<button class="ditem danger" onclick="toggleDrawer(false);clearChat()">${icon("trash")} 清空聊天记录</button>
${drawerAdvHTML(`<button class="ditem" onclick="toggleDrawer(false);exportChat()">${icon("copy")} 复制聊天记录</button>
<button class="ditem" onclick="toggleDrawer(false);exportChatTxt()">${icon("download")} 导出聊天 TXT</button>
<button class="ditem" onclick="toggleDrawer(false);exportChatJsonl()">${icon("download")} 导出 ST JSONL</button>
<button class="ditem" onclick="toggleDrawer(false);importStChat()">${icon("upload")} 导入 ST 聊天记录</button>
<button class="ditem" onclick="toggleDrawer(false);importGouhua()">${icon("upload")} 导入构画便携包</button>
<button class="ditem" onclick="toggleDrawer(false);regexEditor('${jq(CHAT.runId)}','${jq(CHAT.name)}','chat')">${icon("type")} 正则替换</button>
<button class="ditem" onclick="toggleDrawer(false);showSystem()">${icon("settings")} 人设 prompt 预览</button>
<button class="ditem" onclick="toggleDrawer(false);promptDiag()">${icon("chart")} Prompt 诊断</button>`)}
<h3>设置</h3>
<button class="ditem" onclick="exitChatTo('settings')">${icon("settings")} 大模型与 RP 设置</button>
</div>`;
try{ if(typeof quickCfgRestoreDraft === "function") quickCfgRestoreDraft(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
mountChatModelEntry();
attachHeadHide(); /* 先定栏位显隐再渲染：栏位后藏会改变日志可视高度、把已吸底的滚动钳走一截（进场跳一下） */
renderScenChips();
try{ const _sb = document.getElementById("scenbar"); if(_sb && typeof bindEdgeFade === "function") bindEdgeFade(_sb, false); }catch(e){}
renderChat(true, {deferScroll:true}); /* 首屏新 #chatlog 必在底部：显式 forceBottom；滚动落到底推迟到首帧前 rAF，避免同步读 scrollHeight 强制整页布局 */
try{ if(typeof ambientOnOpen === "function") ambientOnOpen(); }catch(e){ console.warn('[fusheng]', e && e.message || e); } /* 三期：离线摘要 + NPC 主动消息门控检查 */
paintChatBg();
updateChapterBadge();
applySoulWarm(); /* 浮生暖系: soul 卡时注入角色头卡 + 快捷 chips */
try{ if(typeof RP_LETTERS !== "undefined" && RP_LETTERS.mountHead) RP_LETTERS.mountHead(); }catch(e){ console.warn('[fusheng]', e && e.message || e); } /* 来信信箱：单聊顶栏信封入口+未读数 */
/* 仅视觉首屏完成后再写偏好与检查主动消息，避免非视觉副作用占首帧主线程。 */
const __afterChatPaint = (fn)=>{
  if(typeof requestAnimationFrame === "function") requestAnimationFrame(()=>requestAnimationFrame(()=>{ try{ fn(); }catch(e){ console.warn('[fusheng]', e && e.message || e); } }));
  else if(typeof setTimeout === "function") setTimeout(fn, 60);
  else fn();
};
const __chatRunAfterPaint = CHAT.runId, __chatNameAfterPaint = CHAT.name;
__afterChatPaint(()=>{
  if(__navGone() || NAV !== "chat" || CHAT.runId !== __chatRunAfterPaint || CHAT.name !== __chatNameAfterPaint) return;
  try{ if(typeof prefRecordChar === "function") prefRecordChar(__chatRunAfterPaint, __chatNameAfterPaint); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{ if(typeof ambientOnOpen === "function") ambientOnOpen(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
});
const k = chatKey(CHAT.runId, CHAT.name);
/* P0-2/P0-3: 读失败≠空历史。读失败时显示错误态并直接返回，绝不写打招呼语覆盖。 */
let __h0 = null, __h0ok = true;
try{ __h0 = getHist(k); }catch(e){ __h0ok = false; }
if(!__h0ok){
const _log = document.getElementById("chatlog");
if(_log) _log.innerHTML = `<div class="msg"><div class="msgcol"><div class="bubble">⚠️ 聊天记录读取失败（存储异常），未做任何写入。历史数据仍在。<br><button class="btn ghost" style="margin-top:8px" onclick="showChat()">重试</button></div></div></div>`;
return;
}
if(typeof RP_RELATION_WIRE !== 'undefined') RP_RELATION_WIRE.enter(CHAT.runId, CHAT.name, __h0);
if(!__h0.length){
/* 游玩统计：空历史进聊天 = 一次开局（纯本地，RP_STATS） */
try{ if(typeof RP_STATS !== "undefined") RP_STATS.recordSession(CHAT.runId, CHAT.name); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* 指定开场开聊：详情页点某开场进来时，首条 AI 消息直接用该开场，不再随机/生成 */
const _po = window.__pendingOpening; window.__pendingOpening = null;
const _ops = (typeof cardOpenings === "function") ? cardOpenings(CHAT.runId, CHAT.name) : [];
if(_po != null && _ops[_po]){
const _openMsg = {mid:(typeof nextMsgId==="function"?nextMsgId():"m"+Date.now().toString(36)), role:"assistant", content:_ops[_po].text, ts:Date.now()};
if(_ops[_po].pcomments && Array.isArray(_ops[_po].pcomments.items) && _ops[_po].pcomments.items.length)
  _openMsg.pcomments = _ops[_po].pcomments;
saveHist(k, [_openMsg]); renderChat();
try{ if(typeof window.autoSceneImgsAfterSend==="function"){ const _oh=getHistSafe(k); window.autoSceneImgsAfterSend(k, _oh, _oh.length-1, {opening:true, force:true}); } }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}else{
greetRetry(CHAT.runId, CHAT.name, cfg, run.novel); /* P0: 等待占位 + 失败错误气泡/重试; P1-4 写前再确认在函数内保留 */
}
}
}

/* ================= 开局招呼语：等待占位 + 失败重试 (P0, aibox 审计) =================
 * 首次开局与「重试」共用。无参调用（重试按钮）时取 window.__greetCtx。
 * 取舍：runId/name 在发起时固定，聊天已切换则失效不执行；cfg 每次优先 getCfg() 重读。
 * 占位/错误气泡均为临时 DOM，不写入历史存档。 */
function greetRetry(runId, name, cfg0, novel){
  if(runId === undefined){
    const s = window.__greetCtx; if(!s) return;
    runId = s.runId; name = s.name; cfg0 = s.cfg; novel = s.novel;
  }
  if(typeof CHAT === "undefined" || !CHAT || CHAT.runId !== runId || CHAT.name !== name){ window.__greetCtx = null; return; }
  const log = document.getElementById("chatlog"); if(!log) return;
  const k = chatKey(runId, name);
  let _h1 = null;
  try{ _h1 = getHist(k); }catch(e){ return; }
  if(_h1.length){ window.__greetCtx = null; return; }
  window.__greetCtx = {runId: runId, name: name, cfg: cfg0, novel: novel};
  const seq = window.__greetSeq = (window.__greetSeq || 0) + 1;
  const alive = () => seq === window.__greetSeq && CHAT && CHAT.runId === runId && CHAT.name === name;
  let cfgNow = cfg0;
  try{ if(typeof getCfg === "function") cfgNow = getCfg() || cfg0; }catch(e){ cfgNow = cfg0; }
  const paint = (html) => {
    const lg = document.getElementById("chatlog"); if(!lg) return;
    let el = document.getElementById("greetPending");
    if(!el){ el = document.createElement("div"); el.id = "greetPending"; el.className = "msg"; lg.appendChild(el); }
    el.innerHTML = `<div class="msgcol"><div class="bubble">${html}</div></div>`;
    lg.scrollTop = lg.scrollHeight;
  };
  const clear = () => { const el = document.getElementById("greetPending"); if(el) el.remove(); };
  paint(`<span style="opacity:.7">${escH(name)} 正在走来……</span>`);
  Promise.resolve().then(() => RP.greeting(runId, name, cfgNow, novel, {sceneText: getSceneText(),
    budget: {maxContext: getRpCfg().maxContext, response: getRpCfg().respTokens,
      preset: getRpCfg().preset, stPreset: resolveStPreset()}})).then(g => {
    /* P1-4: 写前再确认——await 窗口内用户可能已发消息；读失败则放弃写入 */
    let _h2 = null;
    try{ _h2 = getHist(k); }catch(e){ if(alive()) clear(); return; }
    if(_h2.length){ if(alive()) clear(); return; }
    saveHist(k, [{mid:(typeof nextMsgId==="function"?nextMsgId():"m"+Date.now().toString(36)), role:"assistant", content:g, ts:Date.now()}]);
    window.__greetCtx = null;
    if(alive()){ clear(); renderChat(); try{ if(typeof window.autoSceneImgsAfterSend==="function"){ const _oh=getHistSafe(k); window.autoSceneImgsAfterSend(k, _oh, _oh.length-1, {opening:true, force:true}); } }catch(e){ console.warn('[fusheng]', e && e.message || e); } }
  }).catch(err => {
    console.warn("[fusheng] greeting failed", err && err.message || err);
    if(!alive()) return;
    let _h3 = null;
    try{ _h3 = getHist(k); }catch(e){ _h3 = null; }
    if(_h3 && _h3.length){ clear(); return; }
    const m = String(err && (err.message || err.status) || err || "");
    const why = /401|403|unauthori|forbidden|invalid.*key|api.?key/i.test(m) ? "API Key 无效或无权限"
              : /timeout|timed out|abort/i.test(m) ? "请求超时"
              : /network|failed to fetch|load failed|offline/i.test(m) ? "网络连接异常"
              : "接口返回错误";
    paint(`⚠️ 开场招呼生成失败（可能原因：${why}）。可检查网络或「我的 · 设置」里的 API 地址/Key/模型。`
      + (m ? `<div style="margin-top:4px;opacity:.6">${escH(m.slice(0,160))}</div>` : "")
      + `<div style="margin-top:8px"><button class="ditem" onclick="greetRetry()">↻ 重试</button></div>`);
  });
}

/* ================= 聊天内快速切换模型 (2026-12-08) =================
 * UI 易用性清单第 ① 条：不用退出聊天→我的→设置→RP 设置→保存。
 * 事实源与设置页完全一致，按 getCfg 的优先级决定写回哪一层：
 *   1) LLM_ROLES.resolve("chat") 命中（用途指派有效）→ 写 nd_llm_roles_v1 的 chat.model，
 *      厂家 base/key 不动。这与设置页「模型厂家 · 用途分配」的 roleApply 同一条路径。
 *   2) 未命中（无指派 / 厂家缺 Key）→ 写 nd_api_cfg_v1.model，与设置页旧表单
 *      saveCfgUI 同一条路径。
 * 这样两处读到的永远是同一个生效模型，不会出现「设置页显示 A、聊天实际用 B」。
 * 立即生效的依据：sendChatText 每次发送都重新 getCfg()（js/app_plotline.js:662）。 */
function chatModelState(){
var cfg = {};
try{ cfg = (typeof getCfg === "function") ? getCfg() : {}; }catch(e){ cfg = {}; }
var out = {model:String((cfg && cfg.model) || ""), base:(cfg && cfg.base) || "",
provider:"", pid:"", source:"legacy", models:[]};
var role = null;
try{ if(typeof LLM_ROLES !== "undefined") role = LLM_ROLES.resolve("chat"); }catch(e){ role = null; }
if(role){
out.source = "role"; out.provider = role.provider || ""; out.pid = role.pid || "";
try{
var p = LLM_ROLES.providerById(role.pid);
if(p && Array.isArray(p.models)) out.models = p.models.slice();
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
}else{
try{
var cached = JSON.parse(localStorage.getItem("nd_models") || "[]");
if(Array.isArray(cached)) out.models = cached.slice();
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
return out;
}
/* 写回事实源；返回是否成功。只改模型名，不碰 base/key。
 * U7: 写入后回读确认新值生效才算成功；写失败/回读不符返回 false，
 * 上层据此提示"保存失败，仍在使用原模型"，不再误报已切换。 */
function applyChatModel(model){
model = String(model == null ? "" : model).trim();
if(!model) return false;
var role = null;
try{ if(typeof LLM_ROLES !== "undefined") role = LLM_ROLES.resolve("chat"); }catch(e){ role = null; }
try{
if(role){
return LLM_ROLES.setRole("chat", role.pid, model) === true;
}
var c = {};
try{ c = JSON.parse(localStorage.getItem(CFG_KEY) || "{}") || {}; }catch(e){ c = {}; }
if(!c || typeof c !== "object" || Array.isArray(c)) c = {};
c.model = model;
if(typeof saveCfg === "function"){
if(saveCfg(c) !== true) return false;
}else{
try{ localStorage.setItem(CFG_KEY, JSON.stringify(c)); }catch(e){ console.warn('[fusheng]', e && e.message || e); return false; }
}
/* 回读确认：走 getCfg 同一读取路径（含指派覆盖），模型名须等于刚写入的新值 */
var after = null;
try{ after = getCfg(); }catch(e){ after = null; }
return !!(after && after.model === model);
}catch(e){ console.warn('[fusheng]', e && e.message || e); return false; }
}
function chatModelRefreshLabel(){
try{
var el = document.getElementById("chat_model_name");
if(el) el.textContent = chatModelState().model || "未设置";
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
/* 抽屉入口：单聊/群聊/穿越三处抽屉共用。入口本身在抽屉里，不属于聊天页顶部区域，
 * 不参与 attachHeadHide 的沉浸式显隐；选择层是 body 级底部面板，也不在顶部。 */
function chatModelEntryHTML(){
var m = "未设置";
try{ m = chatModelState().model || "未设置"; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
var ic = (typeof icon === "function") ? icon("settings") : "";
var E = (typeof esc === "function") ? esc : function(s){ return String(s == null ? "" : s); };
return '<button class="ditem" id="chat_model_entry" onclick="toggleDrawer(false);openChatModelPicker()">'
+ ic + ' 当前模型：<span id="chat_model_name">' + E(m) + '</span> ›</button>';
}
/* 抽屉里先放静态槽位，渲染完再填入口：避免在 view.innerHTML 模板里新增裸插值，
 * 也让入口能在切换后由 chatModelRefreshLabel 原地更新，不必整页重绘。 */
function mountChatModelEntry(){
try{
var slot = document.getElementById("chat_model_slot");
if(slot) slot.innerHTML = chatModelEntryHTML();
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function chatModelPickerHTML(){
var st = chatModelState();
var E = (typeof esc === "function") ? esc : function(s){ return String(s == null ? "" : s); };
var J = (typeof jq === "function") ? jq : function(s){ return String(s == null ? "" : s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/"/g, "&quot;"); }; /* P2 F-J1 兜底与 escutil.jq 同口径 */
var list = [];
if(st.model) list.push(st.model);
(st.models || []).forEach(function(m){ if(m && list.indexOf(m) < 0) list.push(m); });
var rows = list.map(function(m){
return '<button class="msitem mpitem' + (m === st.model ? " on" : "") + '" onclick="pickChatModel(\'' + J(m) + '\')">'
+ '<span class="mpname">' + E(m) + '</span>'
+ (m === st.model ? '<span class="mpcur">当前</span>' : '')
+ '</button>';
}).join("");
var srcTxt = st.source === "role" ? ('设置页指定连接：' + (st.provider || "未命名")) : "沿用旧接口配置";
return '<div class="mshandle" role="separator" aria-hidden="true"></div>'
+ '<div class="msprev">当前模型：' + E(st.model || "未设置") + ' · ' + E(srcTxt) + '</div>'
+ (rows || '<div class="hint" style="padding:10px 14px">还没有已保存的模型列表，直接在下方输入模型名。</div>')
+ '<div class="mpmanual"><label>手动输入模型名</label>'
+ '<div class="modelrow"><input id="mp_manual" placeholder="与设置页同一个模型名" value="">'
+ '<button class="btn" onclick="chatModelManualApply()">切换</button></div>'
+ '<div class="hint">切换后下一条消息立即生效；写回设置页同一个事实源，不用再去设置页保存。</div></div>'
+ '<button class="msitem mscancel mscancel-lite" onclick="closeChatModelPicker()">取消</button>';
}
function openChatModelPicker(){
try{ closeChatModelPicker(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
var sc = document.createElement("div");
sc.id = "modelpickscrim"; sc.className = "scrim msscrim";
sc.onclick = function(){ closeChatModelPicker(); };
document.body.appendChild(sc);
var sh = document.createElement("div");
sh.id = "modelpick"; sh.className = "msgsheet";
sh.setAttribute("role", "dialog"); sh.setAttribute("aria-modal", "true");
sh.setAttribute("aria-label", "切换聊天模型");
sh.innerHTML = chatModelPickerHTML();
document.body.appendChild(sh);
setTimeout(function(){ sc.classList.add("on"); sh.classList.add("on"); }, 10);
/* 不自动聚焦手动输入框（aibox P1）: 打开面板是来选模型的, 自动弹键盘会盖住大半列表;
   要手输的用户自己点输入框即可。 */
}
function closeChatModelPicker(){
var sh = document.getElementById("modelpick");
var sc = document.getElementById("modelpickscrim");
if(sh) sh.classList.remove("on");
if(sc) sc.classList.remove("on");
setTimeout(function(){
if(sh && sh.parentNode) sh.parentNode.removeChild(sh);
if(sc && sc.parentNode) sc.parentNode.removeChild(sc);
}, 260);
}
function pickChatModel(model){
var m = String(model == null ? "" : model).trim();
if(!m) return;
if(!applyChatModel(m)){
/* U7: 写失败不关面板、不报已切换；当前生效模型仍是原值 */
try{ rpToast("保存失败，仍在使用原模型"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
return;
}
closeChatModelPicker();
chatModelRefreshLabel();
try{ rpToast("已切换到 " + m); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function chatModelManualApply(){
var el = document.getElementById("mp_manual");
var m = el ? String(el.value || "").trim() : "";
if(!m){ try{ rpToast("先输入模型名"); }catch(e){ console.warn('[fusheng]', e && e.message || e); } return; }
pickChatModel(m);
}
