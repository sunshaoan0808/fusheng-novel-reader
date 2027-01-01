/* 浮生 · app 分段 16：平行存档/故事树、Rewind 回溯、Persona、角色卡 PNG 导出
 * v41 从 app.js 原样迁出（原 app.js 第 5054–5513 行，代码未改动）。经典脚本：顶层 function 仍是全局，
 * 顶层 const/let 进共享的全局词法作用域（其它脚本可按裸名访问，但不挂 window）。
 * 加载顺序见 index.html：js/app_*.js 按编号紧挨在 app.js 之前，顺序即原 app.js 内的先后。 */
/* ============ 平行存档 (对标 Xclaw: 多时间线快照, 随时存档/加载/删除) ============ */
function savesKey(){ return "nd_saves_" + chatHistKey(); }
/* nd_saves_ 已入 RP_STORE 真搬家名单（存档内嵌整段 history，体积可观）：
 * 写先落 LS 再 syncBig 搬进 IDB 并删副本；读先问 MEM 镜像（warmCache 预热）、未命中回落 LS。 */
function savesStoreGet(k){
let s = null;
try{ if(typeof RP_STORE!=="undefined") s = RP_STORE.getSync(k); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(s == null){ try{ s = localStorage.getItem(k); }catch(e){ console.warn('[fusheng]', e && e.message || e); } }
return s;
}
function savesStoreSet(k, v){
/* 打磨#1: localStorage 写失败必须抛出给调用方。旧版内部 catch 吞错，导致:
 *  - newSaveSlot/rename/del/rewind 外层 P2-14 quota 分支成死代码（静默假成功）;
 *  - app_character.chatWithOpening 依赖本函数抛错来「备份失败=中止重开」, 被吞后直接清史。
 * 失败时不得碰 RP_STORE 镜像（否则 savesStoreGet 读到幻影新值, 读回校验形同虚设）;
 * LS 已写成功而镜像失败只警告, 不算写失败。 */
try{ localStorage.setItem(k, v); }
catch(e){ console.warn('[fusheng]', e && e.message || e); throw e; }
try{ if(typeof RP_STORE!=="undefined"){ RP_STORE.cacheSet(k, v); RP_STORE.syncBig(k, v); } }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function getSaves(){
const raw = savesStoreGet(savesKey());
try{ const s = JSON.parse(raw == null || raw === "" ? "[]" : raw); if(Array.isArray(s)) return s; }
catch(e){ /* 打磨#8: 不直接当空列表,先走下方回退 */ }
/* 打磨#8: raw 非空但解析失败(镜像/存储被截断)时绕开镜像直读 localStorage;
 * LS 有效则采纳并回写修复镜像——否则后续任何写点都会把「空列表」整体盖回,
 * 用户全部存档被误抹(镜像遮蔽真实数据的静默全清)。 */
if(raw != null && typeof localStorage !== "undefined"){
  try{
    const ls = localStorage.getItem(savesKey());
    if(ls != null && ls !== raw){
      const l = JSON.parse(ls);
      if(Array.isArray(l)){ try{ savesStoreSet(savesKey(), ls); }catch(e){ /* 修复失败不阻断读取 */ } return l; }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
return [];
}
/* 打磨#8: 镜像与 LS 双层都解析不出有效列表时,列表是「读不了」而不是「空」。
 * 各整体回写点(新建/删除/改名/回溯/开新聊)先过这道闸,拒绝用 [] 覆写现场。 */
function savesListBroken(){
try{
const raw = savesStoreGet(savesKey());
if(raw == null || raw === "") return false;
try{ if(Array.isArray(JSON.parse(raw))) return false; }catch(e){}
try{ const ls = localStorage.getItem(savesKey());
    /* 打磨#10: LS 无条目/空串 = 还没有数据,不是「读不了」——新写入会以干净
     * 列表覆盖镜像残坏值,不构成覆写风险;拦死反而让首档永远建不了(自锁死)。 */
    if(ls == null || ls === "") return false;
    if(Array.isArray(JSON.parse(ls))) return false; }catch(e){}
return true;
}catch(e){ return false; }
}
function savesBrokenRefuse(){
rpToastOnce("存档列表读取异常，为避免覆盖已有数据，本次操作已中止；请清理存储空间后重试");
return true;
}
/* 打磨#2: 存档 id 统一防碰撞。同毫秒连续建档/备份会撞 Date.now()，重复 id 使
 * delSaveSlot 的 filter 一删俩、saveTree byId 互遮、loadSaveSlot find 拿错档。
 * newSaveSlot/rewindMsg 原有递增防碰撞口径，补到 loadSaveSlot 备份与 newChatSameRole。 */
function nextSaveId(ss){
let id = Date.now();
while((ss||[]).some(x => x && String(x.id) === String(id))) id++;
return id;
}
/* B7: 平行存档保留上限。所有写点先过这里：超上限裁掉最旧的几份并明确提示，
 * 不再无限增长（审计 §4.1：nd_saves_ 是纯增量、无任何清理入口的键族）。
 * keepId 传入刚写的档 id。打磨#3: 注释声称"当前分支源由 setBranchSrc 另行保护"，
 * 实际从未实现——分支源恰为最旧档时会在别的写点被裁掉(新档 parentId 悬空、
 * 玩家正踩的时间线从树里消失)。现在统一保护: keepId + 当前分支源 +
 * __pruneKeepExtra(loadSaveSlot 把"即将成为分支源的被加载档"塞进名单)。
 * 调用点文本 savesPrune(ss, slot.id|snapshotId) 保持不变(test_b7 静态守卫)。 */
var __pruneKeepExtra = [];
function savesPrune(ss, keepId){
try{
if(typeof RP_LIMITS === "undefined") return 0;
const keep = keepId == null ? [] : [keepId];
const has = (id)=> keep.some(x => String(x) === String(id));
try{
const bsrc = (typeof getBranchSrc === "function" && typeof chatHistKey === "function")
  ? getBranchSrc()[chatHistKey()] : null;
if(bsrc != null && !has(bsrc)) keep.push(bsrc);
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(typeof __pruneKeepExtra !== "undefined" && Array.isArray(__pruneKeepExtra))
  __pruneKeepExtra.forEach(id=>{ if(id != null && !has(id)) keep.push(id); });
return RP_LIMITS.pruneSaves(ss, null, keep).pruned;
}catch(e){ console.warn('[fusheng]', e && e.message || e); return 0; }
}
function notifySavesPruned(count){
if(count) rpToast("存档已达上限 " + count + " 份已清理，保留最新 " + RP_LIMITS.savesMax() + " 份");
}
/* 仅撤销本次写入，不用弹窗前的列表覆盖并发更新。返回值直接并入失败提示。 */
function undoSaveSnapshot(snapshot){
if(!snapshot) return "";
const {key, before, written} = snapshot;
try{
  const current = readSavesForUpdate(key);
  if(current.ok && current.raw === written){
    const expected = before == null && typeof RP_STORE !== "undefined" ? "[]" : before;
    if(expected == null) localStorage.removeItem(key);
    else savesStoreSet(key, expected);
    const restored = readSavesForUpdate(key);
    if(restored.ok && restored.raw === expected) return "";
  }else if(current.ok && current.raw === before && localStorage.getItem(key) !== written) return "";
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
return "存档列表回滚失败，旧档可能缺失或仍有临时备份，请检查平行存档。";
}
/* ============ P1-5: 平行存档故事树: 分支来源(按聊天维度记) ============ */
const BRANCH_KEY = "nd_branchsrc";
const getBranchSrc = ()=>{ try{ return JSON.parse(localStorage.getItem(BRANCH_KEY)) || {}; }catch(e){ return {}; } };
const setBranchSrc = (chatKey, saveId)=>{ const m = getBranchSrc(); m[chatKey] = saveId; try{ localStorage.setItem(BRANCH_KEY, JSON.stringify(m)); }catch(e){ console.warn('[fusheng]', e && e.message || e); } };
/* Q2: 存档快照口径。穿越会话的记忆键是 ("trav", travId)，且时间线还包括
 * RP_PLOTRUN 蓝图状态与穿越世界状态；只备份单聊记忆会让读档把早期历史配上后期时间线。 */
function saveMemCtx(){
  if(CHAT.mode === "single") return {runId: CHAT.runId, name: CHAT.name};
  if(CHAT.mode === "traverse" && CHAT.travId) return {runId: "trav", name: CHAT.travId};
  return null;
}
function cloneSnap(v){
  try{ return v == null ? v : JSON.parse(JSON.stringify(v)); }catch(e){ return v; }
}
/* ============ 平行世界线状态快照（分片④ 2026-12-14） ============
 * 情绪/认知图/世界模拟是一档一键（nd_emotion_v1:<k> / nd_epistemic_v1:<k> / nd_worldsim_<k>）；
 * 羁绊簿 nd_bonds_v1 与生活痕迹 nd_lifesim_v1 是全局总对象，按 runId / chatKey 分槽。
 * 这些键此前从不进存档与回溯快照 → 读档/回溯后角色还留着另一条线的情绪、认知、
 * 羁绊与扑空痕迹（平行线「串味」）。只读写本线那一槽，写失败按原文本回滚。
 * 说明：本分段是经典脚本且测试常按函数名抽取，故不依赖顶层 const，字面量内联。 */
function wlHas(o, k){ return !!(o && Object.prototype.hasOwnProperty.call(o, k)); }
function lsTextRaw(key){ try{ return localStorage.getItem(key); }catch(e){ return null; } }
function lsParseRaw(txt){ try{ return txt == null ? null : JSON.parse(txt); }catch(e){ return null; } }
function lsWriteRaw(key, txt){
  try{ if(txt == null) localStorage.removeItem(key); else localStorage.setItem(key, txt); return true; }
  catch(e){ console.warn('[fusheng]', e && e.message || e); return false; }
}
function wlSlotRead(key, slot){
  const obj = lsParseRaw(lsTextRaw(key));
  if(!obj || typeof obj !== "object" || !Object.prototype.hasOwnProperty.call(obj, slot)) return null;
  return cloneSnap(obj[slot]);
}
/* 当前线五键状态快照；非单聊/穿越返回 null。字段恒在（值可为 null = 该键本无记录，
 * 恢复时清空本线那一槽，不留另一条线的状态）。v:1 标新口径，老快照没有它（回落保留当前值）。 */
function currentWorldlineSnap(){
  try{
    if(!CHAT || (CHAT.mode !== "single" && CHAT.mode !== "traverse") || typeof chatHistKey !== "function") return null;
    const k = chatHistKey(), runId = CHAT.runId || "";
    let emotionSubject = "";
    try{
      if(typeof emoPickSubject === "function") emotionSubject = emoPickSubject(k, (typeof getHistSafe === "function" ? getHistSafe(k) : [])) || "";
      else if(CHAT.mode === "single") emotionSubject = CHAT.name || "";
      else emotionSubject = lsTextRaw("nd_emotion_subj_" + k) || "";
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    const subjKey = emotionSubject ? ("nd_emotion_v1:" + k + "|" + emotionSubject) : "";
    const subjRaw = subjKey ? lsTextRaw(subjKey) : null;
    const legacyRaw = lsTextRaw("nd_emotion_v1:" + k);
    /* 新主体槽有值则按主体槽快照；主体槽为空而旧无主体槽有值时回退旧键，
     * 兼容旧聊天/未迁移数据，避免快照把旧情绪丢成 null。 */
    const useSubj = !!(emotionSubject && (subjRaw != null || legacyRaw == null));
    return {v: 1, emotionSubject: useSubj ? emotionSubject : "",
      emotion: lsParseRaw(useSubj ? subjRaw : legacyRaw),
      epistemic: lsParseRaw(lsTextRaw("nd_epistemic_v1:" + k)),
      worldsim: lsParseRaw(lsTextRaw("nd_worldsim_" + k)),
      bonds: wlSlotRead("nd_bonds_v1", runId),
      lifesim: wlSlotRead("nd_lifesim_v1", k)};
  }catch(e){ console.warn('[fusheng]', e && e.message || e); return null; }
}
/* 恢复：先按当前存储算好全部目标文本（同时记原文本作回滚底），再逐个写；
 * 任一写失败 -> 按原文本回滚已写项并返回 {ok:false, key, rolledBack}，绝不留半状态。
 * 老快照（无 v:1）返回 {ok:true, skipped:"legacy"}，调用方回落保留当前值并提示。 */
function restoreWorldlineSnap(wl){
  if(!wl || wl.v !== 1) return {ok: true, skipped: "legacy"};
  try{
    if(!CHAT || typeof chatHistKey !== "function") return {ok: true, skipped: "nomode"};
    const k = chatHistKey(), runId = CHAT.runId || "";
    const plans = [];
    const planRaw = (key, val)=>{
      const before = lsTextRaw(key), after = val == null ? null : JSON.stringify(val);
      if(before !== after) plans.push({key: key, before: before, after: after});
    };
    const planSlot = (key, slot, val)=>{
      const before = lsTextRaw(key);
      const obj = lsParseRaw(before);
      const base = (obj && typeof obj === "object") ? obj : {};
      if(val == null) delete base[slot]; else base[slot] = cloneSnap(val);
      /* 本线原本无此槽且快照也为空：保持键不存在，不凭空造空对象 */
      const after = (before == null && val == null) ? null : JSON.stringify(base);
      if(before !== after) plans.push({key: key, before: before, after: after});
    };
    if(wlHas(wl, "emotion")){
      /* 老 v1 快照没有 subject，仍回落到旧的无主体键；新快照精确恢复主体槽。 */
      const emotionSubject = wlHas(wl, "emotionSubject") ? String(wl.emotionSubject || "") : "";
      planRaw("nd_emotion_v1:" + k + (emotionSubject ? "|" + emotionSubject : ""), wl.emotion);
      /* 清空新主体槽时也清旧版无主体槽，避免读路径回退后串入旧情绪。 */
      if(emotionSubject && wl.emotion == null) planRaw("nd_emotion_v1:" + k, null);
    }
    if(wlHas(wl, "epistemic")) planRaw("nd_epistemic_v1:" + k, wl.epistemic);
    if(wlHas(wl, "worldsim")) planRaw("nd_worldsim_" + k, wl.worldsim);
    if(wlHas(wl, "bonds")) planSlot("nd_bonds_v1", runId, wl.bonds);
    if(wlHas(wl, "lifesim")) planSlot("nd_lifesim_v1", k, wl.lifesim);
    for(let i = 0; i < plans.length; i++){
      if(!lsWriteRaw(plans[i].key, plans[i].after)){
        const rollbackErrors = [];
        for(let j = i - 1; j >= 0; j--){
          if(!lsWriteRaw(plans[j].key, plans[j].before) || lsTextRaw(plans[j].key) !== plans[j].before)
            rollbackErrors.push(plans[j].key);
        }
        return {ok: false, key: plans[i].key, rolledBack: i,
          rollbackComplete: rollbackErrors.length === 0, rollbackErrors: rollbackErrors};
      }
      if(lsTextRaw(plans[i].key) !== plans[i].after){
        const rollbackErrors = [];
        for(let j = i; j >= 0; j--){
          if(!lsWriteRaw(plans[j].key, plans[j].before) || lsTextRaw(plans[j].key) !== plans[j].before)
            rollbackErrors.push(plans[j].key);
        }
        return {ok: false, key: plans[i].key, rolledBack: i + 1,
          rollbackComplete: rollbackErrors.length === 0, rollbackErrors: rollbackErrors};
      }
    }
    return {ok: true, count: plans.length};
  }catch(e){ console.warn('[fusheng]', e && e.message || e); return {ok: false, key: "", rolledBack: 0}; }
}
/* Snapshot integration uses existing persisted slots, never re-adjudicates state. */
function saveRuntimeScope(){
  if(typeof RP_VARS !== "undefined" && RP_VARS.scopeFor) return RP_VARS.scopeFor(null, CHAT);
  if(CHAT.mode === "traverse") return "nd_rp_vars_v1::trav:" + CHAT.travId + "::";
  if(CHAT.mode === "group") return "nd_rp_vars_v1::group:" + (CHAT.runId || "") + "::" +
    (CHAT.members || []).map(x=>encodeURIComponent(String(x))).sort().join("|");
  return "nd_rp_vars_v1::" + (CHAT.runId || "") + "::" + (CHAT.name || "");
}
function saveRuntimeKeys(){
  if(CHAT.mode === "traverse") return ["trav:" + CHAT.travId];
  return (CHAT.mode === "group" ? (CHAT.members || []) : [CHAT.name || ""])
    .map(name=>(CHAT.runId || "") + "|" + name);
}
function saveRuntimeAuditMatch(entry, scope, keys){
  const s = entry && entry.scope;
  return s === scope || keys.indexOf(s) >= 0 ||
    (CHAT.mode === "traverse" && String(s || "").indexOf("trav:" + CHAT.travId + "|") === 0);
}
function currentSaveRuntimeSnap(){
  const scope = saveRuntimeScope(), keys = saveRuntimeKeys(), ledgers = {};
  if(CHAT.mode !== "traverse") keys.forEach(key=>{ ledgers[key] = wlSlotRead("rp_adjudicate_v1", key); });
  const audit = (typeof RP_ADJUDICATE !== "undefined" && RP_ADJUDICATE.getAuditLog)
    ? RP_ADJUDICATE.getAuditLog() : (lsParseRaw(lsTextRaw("nd_field_audit_v1")) || []);
  return {v:1, vars: lsParseRaw(lsTextRaw(scope)), ledgers: ledgers,
    travLedger: CHAT.mode === "traverse" ? wlSlotRead("rp_adjudicate_trav_v1", CHAT.travId) : null,
    audit: cloneSnap(Array.isArray(audit) ? audit.filter(e=>saveRuntimeAuditMatch(e, scope, keys)) : [])};
}
/* Verified writes, reverse compensation, and cache invalidation. Other chats stay intact.
 * Old saves clear this chat's vars/pending/audit rather than retaining future state. */
function restoreSaveRuntimeSnap(snap){
  const legacy = !snap || snap.v !== 1;
  const v = legacy ? {vars:null, ledgers:{}, travLedger:null, audit:[]} : snap;
  const scope = saveRuntimeScope(), keys = saveRuntimeKeys(), plans = [];
  const plan = (key, value)=>{
    const before = lsTextRaw(key), after = value == null ? null : JSON.stringify(value);
    if(before !== after) plans.push({key:key, before:before, after:after});
  };
  const slots = (key, names, values)=>{
    const obj = lsParseRaw(lsTextRaw(key)) || {};
    names.forEach(name=>{ const value = values[name]; if(value == null) delete obj[name]; else obj[name] = cloneSnap(value); });
    plan(key, obj);
  };
  const sync = ()=>{
    if(typeof RP_WIRING !== "undefined" && RP_WIRING.refreshLedgerSnapshots) RP_WIRING.refreshLedgerSnapshots(keys);
    if(typeof RP_ADJUDICATE !== "undefined" && RP_ADJUDICATE.refreshAuditSnapshot) RP_ADJUDICATE.refreshAuditSnapshot();
  };
  let attempted = 0;
  try{
    plan(scope, v.vars);
    if(CHAT.mode === "traverse") slots("rp_adjudicate_trav_v1", [CHAT.travId], {[CHAT.travId]:v.travLedger});
    else slots("rp_adjudicate_v1", keys, v.ledgers || {});
    const allAudit = (typeof RP_ADJUDICATE !== "undefined" && RP_ADJUDICATE.getAuditLog)
      ? RP_ADJUDICATE.getAuditLog() : (lsParseRaw(lsTextRaw("nd_field_audit_v1")) || []);
    plan("nd_field_audit_v1", (Array.isArray(allAudit) ? allAudit : [])
      .filter(e=>!saveRuntimeAuditMatch(e, scope, keys)).concat(cloneSnap(v.audit || [])).slice(-100));
    for(let i = 0; i < plans.length; i++){
      attempted = i + 1;
      if(!lsWriteRaw(plans[i].key, plans[i].after) || lsTextRaw(plans[i].key) !== plans[i].after)
        throw new Error("runtime snapshot write failed: " + plans[i].key);
    }
    sync();
    return {ok:true, legacy:legacy};
  }catch(e){
    const errors = [];
    for(let i = attempted - 1; i >= 0; i--){
      if(lsTextRaw(plans[i].key) !== plans[i].before &&
        (!lsWriteRaw(plans[i].key, plans[i].before) || lsTextRaw(plans[i].key) !== plans[i].before)) errors.push(plans[i].key);
    }
    try{ sync(); }catch(e2){ errors.push("runtime-cache"); }
    return {ok:false, rollbackComplete:errors.length === 0, rollbackErrors:errors, err:String(e)};
  }
}
function currentMemSnap(){
  const c = saveMemCtx();
  if(!c || typeof RP_MEM === "undefined" || !RP_MEM.get) return null;
  try{ return cloneSnap(RP_MEM.get(c.runId, c.name)); }catch(e){ return null; }
}
function currentGroupHostSnap(){
  if(CHAT.mode !== "group" || typeof RP_GROUP_HOST === "undefined") return null;
  try{ return RP_GROUP_HOST.snapshot(chatHistKey(), CHAT.runId, CHAT.members); }catch(e){ return null; }
}
function restoreGroupHostSnap(s){
  if(CHAT.mode !== "group" || typeof RP_GROUP_HOST === "undefined") return;
  try{ RP_GROUP_HOST.restore(chatHistKey(), s && s.host, getHistSafe(chatHistKey())); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function currentSingleSnap(){
if(CHAT.mode !== "single") return null;
return {favor: typeof RP_WIRING !== "undefined" ? RP_WIRING.favorOf(CHAT.runId, CHAT.name) : null,
  relations: typeof AGENT_RELATIONS !== "undefined" ? cloneSnap(AGENT_RELATIONS.getDyn(CHAT.runId, CHAT.name)) : null,
  world: typeof RP_WORLDSIM !== "undefined" ? cloneSnap(RP_WORLDSIM.get(chatHistKey())) : null,
  scene: typeof getSceneText === "function" ? getSceneText() : "",
  stage: typeof RP_STAGE !== "undefined" ? cloneSnap(RP_STAGE.getSel(CHAT.runId, CHAT.name)) : null,
  wl: (typeof currentWorldlineSnap === "function" ? currentWorldlineSnap() : null)};
}
/* 返回 {ok, wl, skipped}：wl 恢复失败时返回 ok:false 且不写其它字段（调用方中止读档） */
function restoreSingleSnap(s){
const v = s && s.single; if(!v || CHAT.mode !== "single") return {ok: true, skipped: "legacy"};
let wlr = {ok: true, skipped: "legacy"};
if(v.wl && typeof restoreWorldlineSnap === "function") wlr = restoreWorldlineSnap(v.wl);
if(wlr && wlr.ok === false) return {ok: false, wlr: wlr, rollbackComplete: wlr.rollbackComplete !== false};
/* 打磨#11: 以下字段写全部裸调用,任一改状态字段抛错(存储配额等)会把异常冒出
 * 函数→loadSaveSlot 不 catch→async reject:世界线已恢复而聊天记录留在旧线,
 * 半状态且零提示。改为逐字段 try 收集失败项,其余照常恢复,调用方如实提示。 */
const failed = [];
const attempt = (name, fn)=>{ try{ fn(); }catch(e){ failed.push(name); console.warn('[fusheng] restoreSingleSnap '+name, e && e.message || e); } };
if(typeof v.favor === "number" && typeof RP_WIRING !== "undefined") attempt("好感", ()=>RP_WIRING.setFavor(CHAT.runId, CHAT.name, v.favor));
if(Array.isArray(v.relations) && typeof AGENT_RELATIONS !== "undefined") attempt("动态关系", ()=>AGENT_RELATIONS.setDyn(CHAT.runId, CHAT.name, cloneSnap(v.relations)));
/* 新快照的 worldsim 已由 wl 原样恢复（含"本无记录"的清空语义），不再二次写，
 * 避免 v.world==null 时把刚清掉的键写成字符串 "null"。旧快照走原口径。 */
if(typeof RP_WORLDSIM !== "undefined" && !(v.wl && v.wl.v === 1 && wlr && wlr.ok)) attempt("世界模拟", ()=>RP_WORLDSIM.save(chatHistKey(), cloneSnap(v.world)));
if(typeof setSceneText === "function") attempt("场景", ()=>setSceneText(v.scene || ""));
if(typeof RP_STAGE !== "undefined") attempt("舞台", ()=>RP_STAGE.setSel(CHAT.runId, CHAT.name, typeof v.stage === "string" ? v.stage : (v.stage && v.stage.stageId || "")));
return {ok: true, wl: wlr, failed: failed};
}
function currentTravSnap(){
  if(CHAT.mode !== "traverse" || !CHAT.travId) return null;
  const out = {plotrunId: null, plotrun: null, ws: null,
    wl: (typeof currentWorldlineSnap === "function" ? currentWorldlineSnap() : null)};
  try{
    const t = (typeof RP_TRAVERSE !== "undefined" && RP_TRAVERSE.get) ? RP_TRAVERSE.get(CHAT.travId) : null;
    out.plotrunId = (t && t.plotrunId) || null;
    if(out.plotrunId && typeof RP_PLOTRUN !== "undefined" && RP_PLOTRUN.load)
      out.plotrun = cloneSnap(RP_PLOTRUN.load(out.plotrunId));
    if(typeof RP_TRAVERSE !== "undefined" && RP_TRAVERSE.getState)
      out.ws = cloneSnap(RP_TRAVERSE.getState(CHAT.travId));
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return out;
}
function restoreSaveMemory(s){
  if(!s || !Object.prototype.hasOwnProperty.call(s, "mem")) return;
  const c = saveMemCtx();
  if(!c || typeof RP_MEM === "undefined") return;
  try{
    if(s.mem) RP_MEM.save(c.runId, c.name, cloneSnap(s.mem));
    else if(s.mem === null && RP_MEM.clear) RP_MEM.clear(c.runId, c.name);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function restoreSaveTrav(s){
  if(!s || CHAT.mode !== "traverse" || !CHAT.travId) return {ok: true};
  /* 世界线五键先恢复（失败回滚且不碰蓝图/世界状态，避免半状态） */
  const wlBefore = (typeof currentWorldlineSnap === "function") ? currentWorldlineSnap() : null;
  let wlr = {ok: true, skipped: "legacy"};
  if(s.trav && s.trav.wl && typeof restoreWorldlineSnap === "function") wlr = restoreWorldlineSnap(s.trav.wl);
  if(wlr && wlr.ok === false) return {ok: false, wlr: wlr, rollbackComplete: wlr.rollbackComplete !== false};
  /* 打磨#6: 旧版 try 包住两步写、saveState 抛错被吞仍返回 ok:true →
   * loadSaveSlot 照常覆盖聊天记录,蓝图已回退而世界状态留在未来(半状态假成功)。
   * 现在分步取原值底,任一步失败→回滚已写步骤并报 ok:false(调用方中止读档)。 */
  let prId = null, prBefore = null, prHasBefore = false, prAttempted = false, wsAttempted = false;
  let wsBefore = null, wsHasBefore = false;
  try{
    const t = (typeof RP_TRAVERSE !== "undefined" && RP_TRAVERSE.get) ? RP_TRAVERSE.get(CHAT.travId) : null;
    prId = (t && t.plotrunId) || (s.trav && s.trav.plotrunId) || null;
    if(typeof RP_PLOTRUN !== "undefined" && prId){
      if(RP_PLOTRUN.load){ prBefore = cloneSnap(RP_PLOTRUN.load(prId)); prHasBefore = true; }
      prAttempted = true;
      if(s.trav && s.trav.plotrun && s.trav.plotrun.id) RP_PLOTRUN.save(cloneSnap(s.trav.plotrun));
      else if(RP_PLOTRUN.reset) RP_PLOTRUN.reset(prId); /* 老存档无蓝图快照: 清掉后期进度，绝不用未来节点配早期历史 */
    }
    if(typeof RP_TRAVERSE !== "undefined" && RP_TRAVERSE.saveState){
      if(RP_TRAVERSE.getState){ wsBefore = cloneSnap(RP_TRAVERSE.getState(CHAT.travId)); wsHasBefore = true; }
      wsAttempted = true;
      if(s.trav && s.trav.ws) RP_TRAVERSE.saveState(CHAT.travId, cloneSnap(s.trav.ws));
      else if(RP_TRAVERSE.defaultState) RP_TRAVERSE.saveState(CHAT.travId, RP_TRAVERSE.defaultState());
    }
  }catch(e){
    console.warn('[fusheng]', e && e.message || e);
    /* 逆序补偿各层并分别捕获失败，确保一层补偿失败不会跳过其他层。 */
    const rollbackErrors = [];
    if(wsAttempted && wsHasBefore && typeof RP_TRAVERSE !== "undefined" && RP_TRAVERSE.saveState){
      try{ RP_TRAVERSE.saveState(CHAT.travId, cloneSnap(wsBefore)); }
      catch(e2){ rollbackErrors.push("travws"); console.warn('[fusheng] restoreSaveTrav ws rollback failed', e2 && e2.message || e2); }
    }
    if(prAttempted && prId && typeof RP_PLOTRUN !== "undefined"){
      try{
        if(prHasBefore && prBefore && prBefore.id) RP_PLOTRUN.save(cloneSnap(prBefore));
        else if(RP_PLOTRUN.reset) RP_PLOTRUN.reset(prId);
      }catch(e2){ rollbackErrors.push("plotrun"); console.warn('[fusheng] restoreSaveTrav plotrun rollback failed', e2 && e2.message || e2); }
    }
    let wlRollback = {ok: true, skipped: "no-snapshot"};
    if(wlBefore && typeof restoreWorldlineSnap === "function") wlRollback = restoreWorldlineSnap(wlBefore);
    if(wlRollback && wlRollback.ok === false) rollbackErrors.push("worldline");
    return {ok: false, err: e && e.message || String(e), rollbackComplete: rollbackErrors.length === 0,
      rollbackErrors: rollbackErrors, wlRollback: wlRollback};
  }
  return {ok: true, wl: wlr};
}
/* 存档树: parentId 指向存在的存档才算父子, 否则按根节点平铺(兼容旧存档) */
/* Plot forks use the same scoped snapshots as manual saves. Capture before
 * sending: the traverse reply itself can already update variables and favor. */
function plotCheckpoint(){
  if(CHAT.mode !== 'traverse' || !CHAT.travId || RP_TRAVERSE.get(CHAT.travId)?.mode !== 'plotline') return null;
  const trav=currentTravSnap(), s=trav?.plotrun;
  if(!s || !trav.ws || !trav.wl || s.ending?.status==='settled') return null;
  const relations={};
  for(const key of ['rp_wire_favor_v1','rp_adjudicate_v1']){
    const all=JSON.parse(localStorage.getItem(key)||'{}');
    relations[key]=Object.fromEntries(Object.entries(all).filter(([slot])=>slot.startsWith(s.runId+'|')));
  }
  const k=chatHistKey();
  return cloneSnap({k,trav,relations,runtime:currentSaveRuntimeSnap(),history:getHist(k),mem:currentMemSnap(),plot:getPlot()});
}
function plotCheckpoints(){
  const list=lsParseRaw(lsTextRaw('nd_plot_forks_v1'));
  return Array.isArray(list)?list:[];
}
function readPlotCheckpointsStrict(){
  const key='nd_plot_forks_v1';
  let raw;
  try{ raw=localStorage.getItem(key); }
  catch(e){ console.warn('[fusheng] plot checkpoints read failed',e&&e.message||e); return {ok:false,error:'read_failed'}; }
  if(raw==null) return {ok:true,list:[]};
  try{
    const list=JSON.parse(raw);
    if(!Array.isArray(list)) return {ok:false,error:'invalid_data'};
    return {ok:true,list};
  }catch(e){
    console.warn('[fusheng] plot checkpoints parse failed',e&&e.message||e);
    return {ok:false,error:'invalid_data'};
  }
}
function forgetPlotCheckpoints(id){
  const read=readPlotCheckpointsStrict();
  if(!read.ok) return false;
  const list=read.list, keep=list.filter(x=>x?.trav?.plotrunId!==id);
  if(keep.length!==list.length) return !!lsWriteRaw('nd_plot_forks_v1',JSON.stringify(keep));
  return true;
}
function storePlotCheckpoint(snap){
  if(!snap || snap.k!==chatHistKey()) return false;
  const read=readPlotCheckpointsStrict();
  if(!read.ok) return false;
  const list=[snap,...read.list.slice(0,2)];
  while(list.length){
    const raw=JSON.stringify(list);
    if(raw.length<=750000 && lsWriteRaw('nd_plot_forks_v1',raw)) return true;
    list.pop();
  }
  return false;
}
function latestPlotCheckpoint(id){
  return plotCheckpoints().find(x=>x?.k===chatHistKey() && x.trav?.plotrun?.id===id && x.trav.plotrunId===id && x.runtime && x.relations);
}
function applyPlotCheckpoint(x){
  const s=x.trav.plotrun;
  if(!restoreSaveRuntimeSnap(x.runtime).ok || !restoreWorldlineSnap(x.trav.wl).ok) throw Error('runtime');
  // Do not call plotrun.save: it merges forward state and advances updatedAt.
  localStorage.setItem('nd_plotrun_'+s.id,JSON.stringify(s));
  RP_TRAVERSE.saveState(CHAT.travId,cloneSnap(x.trav.ws));
  for(const key of ['rp_wire_favor_v1','rp_adjudicate_v1']){
    const all=JSON.parse(localStorage.getItem(key)||'{}');
    for(const slot of Object.keys(all)) if(slot.startsWith(s.runId+'|')) delete all[slot];
    Object.assign(all,x.relations[key]);
    localStorage.setItem(key,JSON.stringify(all));
  }
  if(typeof RP_WIRING!=='undefined') RP_WIRING.refreshPlotRelations(s.runId);
  saveHist(x.k,cloneSnap(x.history)); restoreSaveMemory(x);
  if(x.plot==null) localStorage.removeItem(plotKey()); else savePlot(x.plot);
  if(JSON.stringify(plotCheckpoint())!==JSON.stringify(x)) throw Error('snapshot mismatch');
}
function restorePlotCheckpoint(x){
  const before=plotCheckpoint();
  if(!before || x?.k!==before.k || x.trav.plotrun.id!==before.trav.plotrun.id || x.trav.plotrun.runId!==before.trav.plotrun.runId) return false;
  try{
    applyPlotCheckpoint(x);
    RP_ENDING_JUDGE.clearCache();
    return true;
  }catch(e){
    console.warn('plot rewind failed',e);
    try{ applyPlotCheckpoint(before); }catch(err){ console.error('plot rewind rollback failed',err); }
    return false;
  }
}
function saveTree(){
const ss = getSaves();
const byId = {}; ss.forEach(s=>{ byId[s.id] = s; });
const children = {}, roots = [];
ss.forEach(s=>{
const pid = (s.parentId!=null && byId[s.parentId]) ? s.parentId : null;
if(pid==null) roots.push(s);
else (children[pid] = children[pid] || []).push(s);
});
roots.sort((a,b)=>b.ts-a.ts);
Object.keys(children).forEach(k=>children[k].sort((a,b)=>a.ts-b.ts));
return {roots, children};
}
window.openSaves = ()=>{ renderSaves(); };
/* 故事树流程图（2026-12-02 缺口 #2 补件）：与列表同一棵 saveTree，
 * 纯函数布局（代际定 x、DFS 序定 y）+ SVG 节点图，点节点即加载该存档。 */
let __savesView = "list";
function saveFlowLayout(tree){
  const NW = 168, NH = 46, GX = 42, GY = 20;
  const nodes = [], edges = [];
  let row = 0, maxDepth = 0;
  const walk = (s, depth, parent)=>{
    const x = depth * (NW + GX), y = row * (NH + GY);
    const node = { id: s.id, name: s.name || "未命名存档", ts: s.ts, n: (s.history || []).length,
      depth: depth, x: x, y: y, cx: x + NW, cy: y + NH / 2 };
    nodes.push(node);
    if(parent) edges.push({ x1: parent.cx, y1: parent.cy, x2: x, y2: node.cy });
    if(depth > maxDepth) maxDepth = depth;
    row++;
    (tree.children[s.id] || []).forEach(c => walk(c, depth + 1, node));
  };
  (tree.roots || []).forEach(r => walk(r, 0, null));
  return { nodes: nodes, edges: edges,
    w: (maxDepth + 1) * (NW + GX) + 8, h: Math.max(1, row) * (NH + GY) + 8, NW: NW, NH: NH };
}
function saveFlowSVG(tree){
  const L = saveFlowLayout(tree);
  const fmtT = (ts)=> new Date(ts).toLocaleString("zh-CN", {month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit"});
  const edgeSvg = L.edges.map(e=>{
    const mx = (e.x1 + e.x2) / 2;
    return `<path d="M${e.x1} ${e.y1} C ${mx} ${e.y1}, ${mx} ${e.y2}, ${e.x2} ${e.y2}" fill="none" style="stroke:var(--gold-soft);stroke-width:1.6"/>`;
  }).join("");
  const nodeSvg = L.nodes.map(nd=>{
    const nm = nd.name.length > 9 ? nd.name.slice(0, 9) + "…" : nd.name;
    return `<g onclick="loadSaveSlot(${jq(nd.id)})" style="cursor:pointer">`
      + `<rect x="${nd.x}" y="${nd.y}" width="${L.NW}" height="${L.NH}" rx="10" style="fill:var(--card);stroke:${nd.depth ? "var(--line)" : "var(--gold-soft)"};stroke-width:1.4"/>`
      + `<text x="${nd.x + 10}" y="${nd.y + 19}" style="fill:var(--ink);font-size:12.5px;font-weight:600">${esc(nm)}</text>`
      + `<text x="${nd.x + 10}" y="${nd.y + 36}" style="fill:var(--muted);font-size:10.5px">${esc(fmtT(nd.ts))} · ${nd.n} 条${nd.depth ? " · 分支" : ""}</text></g>`;
  }).join("");
  return `<svg width="${L.w}" height="${L.h}" viewBox="0 0 ${L.w} ${L.h}" role="img" aria-label="故事树流程图">${edgeSvg}${nodeSvg}</svg>`;
}
window.toggleSavesView = ()=>{ __savesView = (__savesView === "flow") ? "list" : "flow"; renderSaves(); };
/* ============ 世界线对比卡（分片④ 2026-12-14，纯规则零 LLM） ============
 * 对比某个存档与当前线：分叉点摘要 / 消息条数差 / 好感差 / 关键记忆差异。
 * wlSnippet 也为回溯分支名提供分叉点摘要。 */
function wlSnippet(m, n){
  const max = n || 12;
  const raw = (m && m.content != null ? String(m.content) : "").replace(/\s+/g, " ").trim();
  if(!raw) return "";
  return raw.length > max ? raw.slice(0, max) + "…" : raw;
}
function wlWho(m){
  if(!m) return "";
  if(m.role === "user") return "你";
  if(m.role === "assistant") return (typeof CHAT !== "undefined" && CHAT && CHAT.name) || "角色";
  return m.role || "系统";
}
function wlMsgBrief(m){
  if(!m) return "";
  return wlWho(m) + "：" + (wlSnippet(m, 24) || "（空）");
}
function wlKeyMems(mem){
  if(!mem || typeof mem !== "object") return [];
  const out = [];
  const add = (t)=>{
    t = (t == null ? "" : String(t)).replace(/\s+/g, " ").trim().slice(0, 60);
    if(t && out.indexOf(t) < 0) out.push(t);
  };
  (Array.isArray(mem.short) ? mem.short : []).forEach((m)=>{ if(m && m.pin) add(m.fact || m.view || ""); });
  (Array.isArray(mem.profile3) ? mem.profile3 : []).forEach((p)=>{ if(p && (p.pin || p.kind === "fact")) add(p.text || p.fact || ""); });
  (Array.isArray(mem.event3) ? mem.event3 : []).forEach((e)=>{ if(e && !e.merged && !e.legacy) add(e.topic || ""); });
  return out;
}
function worldlineDiff(s, curHist, curFavor, curMem){
  const a = (s && Array.isArray(s.history)) ? s.history : [];
  const b = Array.isArray(curHist) ? curHist : [];
  const key = (m)=> m ? (String(m.role || "") + "|" + String(m.content == null ? "" : m.content)) : "";
  let i = 0;
  while(i < a.length && i < b.length && key(a[i]) === key(b[i])) i++;
  const diverged = i < a.length && i < b.length;
  const same = a.length === b.length && i === a.length;
  const fork = {
    index: i, diverged: diverged, same: same,
    saveMsg: diverged ? wlMsgBrief(a[i]) : "",
    curMsg: diverged ? wlMsgBrief(b[i]) : "",
    commonLast: i > 0 ? wlMsgBrief(b[i - 1]) : ""
  };
  const sFavor = (s && s.single && typeof s.single.favor === "number") ? s.single.favor : null;
  const cFavor = typeof curFavor === "number" ? curFavor : null;
  const favorDiff = (sFavor != null && cFavor != null) ? Math.round((cFavor - sFavor) * 10) / 10 : null;
  const mSave = wlKeyMems(s && s.mem);
  const mCur = wlKeyMems(curMem);
  const onlySave = mSave.filter((x)=> mCur.indexOf(x) < 0).slice(0, 3);
  const onlyCur = mCur.filter((x)=> mSave.indexOf(x) < 0).slice(0, 3);
  return {
    fork: fork,
    count: {save: a.length, cur: b.length, diff: b.length - a.length},
    favor: {save: sFavor, cur: cFavor, diff: favorDiff},
    mem: {onlySave: onlySave, onlyCur: onlyCur}
  };
}
function worldlineCardHtml(s, d){
  const f = d.fork;
  let forkLine;
  if(f.same) forkLine = "与当前线完全一致（" + d.count.cur + " 条消息）";
  else if(f.diverged) forkLine = "第 " + (f.index + 1) + " 条起分叉：存档「" + f.saveMsg + "」／当前线「" + f.curMsg + "」";
  else if(d.count.save > d.count.cur) forkLine = "未分叉：存档在共同前缀之后多出 " + (d.count.save - f.index) + " 条；共同最后一条：" + (f.commonLast || "（无）");
  else forkLine = "未分叉：当前线从该存档继续到 " + d.count.cur + " 条；共同最后一条：" + (f.commonLast || "（无）");
  const cntLine = "消息条数：存档 " + d.count.save + " ／ 当前 " + d.count.cur + "（差 " + (d.count.diff > 0 ? "+" : "") + d.count.diff + "）";
  const favLine = "好感：存档 " + (d.favor.save == null ? "未知" : d.favor.save) + " ／ 当前 " + (d.favor.cur == null ? "未知" : d.favor.cur)
    + (d.favor.diff == null ? "" : "（差 " + (d.favor.diff > 0 ? "+" : "") + d.favor.diff + "）");
  const memLine = (d.mem.onlySave.length || d.mem.onlyCur.length)
    ? ("关键记忆差异："
      + (d.mem.onlySave.length ? "<br>· 仅存档有：" + d.mem.onlySave.map(esc).join("；") : "")
      + (d.mem.onlyCur.length ? "<br>· 仅当前线有：" + d.mem.onlyCur.map(esc).join("；") : ""))
    : "关键记忆差异：无明显差异";
  return "<div><b>存档「" + esc(s && s.name || "未命名") + "」</b> 对比当前线</div>"
    + "<div style=\"margin-top:8px\">分叉点：" + esc(forkLine) + "</div>"
    + "<div style=\"margin-top:4px\">" + esc(cntLine) + "</div>"
    + "<div style=\"margin-top:4px\">" + esc(favLine) + "</div>"
    + "<div style=\"margin-top:4px\">" + memLine + "</div>";
}
window.worldlineCompare = (id)=>{
  const s = getSaves().find((x)=> x.id == id);
  if(!s) return;
  let curHist = [];
  try{ curHist = getHist(chatHistKey()) || []; }catch(e){ curHist = []; }
  let curFavor = null;
  try{
    if(typeof CHAT !== "undefined" && CHAT.mode === "single" && typeof RP_WIRING !== "undefined" && RP_WIRING.favorOf)
      curFavor = RP_WIRING.favorOf(CHAT.runId, CHAT.name);
  }catch(e){ curFavor = null; }
  const curMem = (typeof currentMemSnap === "function") ? currentMemSnap() : null;
  const d = worldlineDiff(s, curHist, curFavor, curMem);
  uiMessage("世界线对比", worldlineCardHtml(s, d));
};
function renderSaves(){
const __kp = __scrollKeepBegin("saves");
__backAction = ()=>showChat();
document.body.classList.remove("chatmode","immersive"); /* P2-1: 切页同时清 immersive, 不留残 */
const label = CHAT.mode==="group" ? ("群聊·"+CHAT.members.length+"人") : CHAT.name;
titleEl.innerHTML = icon("save")+" 平行存档"; subEl.textContent = label + " · 多时间线快照";
const fmtT = (ts)=> new Date(ts).toLocaleString("zh-CN",{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"});
/* P1-5: 故事树渲染(树形缩进 + 连线, 旧存档无 parentId 按平铺显示) */
const tree = saveTree();
let rows = "";
const walk = (s, depth, conn)=>{
const n = (s.history||[]).length;
const last = (s.history||[]).filter(m=>m.role==="assistant").slice(-1)[0];
const prev = last ? esc(String(last.content||"").slice(0,60)) : "（空）";
const badge = s.parentId ? ` <span class="badge">分支</span>` : "";
rows += `<div class="snode" style="margin-left:${depth*20}px">`
+ (depth?`<div class="stree">${conn}</div>`:"")
+ `<div class="card save-card"><div class="save-name">${esc(s.name||"未命名存档")}${badge}</div>`
+ `<div class="meta">${fmtT(s.ts)} · ${n} 条消息</div>`
+ `<div class="save-prev">${prev}</div>`
+ `<div class="btnrow" style="margin-top:8px">`
+ `<button class="btn" onclick="loadSaveSlot(${jq(s.id)})">${icon("download")} 加载</button>`
+ `<button class="btn ghost" onclick="worldlineCompare(${jq(s.id)})">对比当前线</button>`
+ `<button class="btn ghost" onclick="renameSaveSlot(${jq(s.id)})">改名</button>`
+ `<button class="btn danger" onclick="delSaveSlot(${jq(s.id)})">删除</button>`
+ `</div></div></div>`;
(tree.children[s.id]||[]).forEach((c,i,arr)=>walk(c, depth+1, i===arr.length-1?"└─":"├─"));
};
tree.roots.forEach(s=>walk(s, 0, ""));
const bodyHtml = (rows && __savesView === "flow")
? `<div class="saveflow">` + saveFlowSVG(tree) + `</div>`
: (rows ? `<div class="timeline">` + rows + `</div>` : `<div class="empty"><span class="big">${icon("save",44)}</span>还没有存档<br><span style="font-size:calc(12px * var(--fs))">在关键剧情点存个档，就能随时回到这条时间线，或从这里分出新的平行剧情</span></div>`);
view.innerHTML = `<button class="back" onclick="showChat()">${icon("back")} 返回</button>
<div class="btnrow" style="margin-bottom:10px"><button class="btn" onclick="newSaveSlot()">＋ 新建存档</button><button class="btn ghost" onclick="toggleSavesView()">🗺 流程图 / 列表</button></div>
<div class="hint">加载某个存档后, 新建的存档会从它分出一条分支, 形成故事树。</div>`
+ bodyHtml
+ `<div style="height:40px"></div>`;
__scrollKeepEnd(__kp);
}
/* Tier2 #11: 本聊摘要框 (Janitor "Enter a summary for your chat. This will be included into the prompt as long-term memory.")。
 * 按聊天存, important 池最高优先级 (排在铁律之前), 1000 字。 */
window.chatsumCount = ()=>{
const ta = document.getElementById("chatsum_box"), c = document.getElementById("chatsum_cnt");
if(ta && c) c.textContent = ta.value.length + "/" + RP_MEM.CHATSUM_MAX;
};
window.saveChatSumUI = ()=>{
const ta = document.getElementById("chatsum_box");
if(!ta) return;
const r = RP_MEM.saveChatSummary(DETAIL.runId, DETAIL.name, ta.value);
if(!r.ok){ rpToast("本聊摘要未保存，请重试；输入已保留。"); return; }
chatsumCount();
rpToast(r.truncated ? "已保存（超 1000 字部分已截断）" : "本聊摘要已保存，每次对话会最先注入");
};
window.taCount = (taId, cntId, max)=>{
const ta = document.getElementById(taId), c = document.getElementById(cntId);
if(ta && c) c.textContent = ta.value.length + "/" + max;
};
window.ironlawCount = ()=>{
const ta = document.getElementById("ironlaw_box"), c = document.getElementById("ironlaw_cnt");
if(ta && c) c.textContent = ta.value.length + "/2000";
};
window.saveIronLawUI = ()=>{
const ta = document.getElementById("ironlaw_box");
const v = ta ? ta.value : "";
const card = RP.findCard(DETAIL.runId, DETAIL.name) || {};
const r = RP_MEM.saveIronLaw(DETAIL.runId, DETAIL.name, card.id || null, v);
if(!r.ok){ rpToast("铁律记忆未保存，请重试；输入已保留。"); return; }
ironlawCount();
rpToast(r.truncated ? "已保存（超 2000 字部分已截断）" : "铁律记忆已保存，对话时会永远最先注入");
};
/* Tier2 #15: 单聊选项 (concise 简洁回复开关), 按聊天存 */
const chatOptKey = (runId, name)=> `nd_chatopt_${runId}_${name}`;
const getChatOpt = (runId, name)=>{
try{ return Object.assign({concise:false}, JSON.parse(localStorage.getItem(chatOptKey(runId, name))||"{}")); }
catch(e){ return {concise:false}; }
};
const saveChatOpt = (runId, name, o)=>{
try{ localStorage.setItem(chatOptKey(runId, name), JSON.stringify(o||{})); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
};
window.saveConciseUI = ()=>{
const sw = document.getElementById("concise_sw");
if(!sw) return;
const o = getChatOpt(DETAIL.runId, DETAIL.name);
o.concise = !!sw.checked;
saveChatOpt(DETAIL.runId, DETAIL.name, o);
rpToast(sw.checked ? "简洁回复已开启" : "简洁回复已关闭");
};
/* Tier2 #9: 带复选框的确认弹窗 (C.AI "Copy facts and Story Memory to new chat" 风格)。
 * 返回 Promise: 勾选状态 true/false, 取消/点遮罩返回 null
 *
 * innerHTML 契约（P2 F-X9，2026-12-17 全仓调用点巡检）：bodyHtml 是 HTML 片段，
 * 弹窗本体不做二次转义（要支持 <br>/<b> 等排版）。标题/checkLabel/okLabel 由本函数转义；
 * 调用方必须保证 bodyHtml 内一切用户/导入/LLM 动态文本先过 esc()/escH()/jq()。
 * 巡检结论：唯一调用点（本文件 newSaveSlot 新建存档）bodyHtml 为静态文案，合规。 */
window.confirmCheck = (title, bodyHtml, checkLabel, okLabel)=>{
return new Promise((resolve)=>{
const ov = document.createElement("div");
ov.className = "cfcheck";
ov.innerHTML = `<div class="cfbox"><div class="cfttl">${esc(title)}</div><div class="cfbody">${bodyHtml}</div>`
+ `<label class="cfrow"><input type="checkbox" id="cfcheck_box" checked> ${esc(checkLabel)}</label>`
+ `<div class="cfbtns"><button class="btn ghost" id="cfcheck_cancel">取消</button>`
+ `<button class="btn" id="cfcheck_ok">${esc(okLabel||"确定")}</button></div></div>`;
document.body.appendChild(ov); mountModal(ov);
const done = (v)=>{ unmountModal(ov); resolve(v); };
ov.__motionClose = ()=>done(false);
ov.querySelector("#cfcheck_cancel").onclick = ()=>done(null);
ov.onclick = (e)=>{ if(e.target === ov) done(null); };
ov.querySelector("#cfcheck_ok").onclick = ()=>done(!!ov.querySelector("#cfcheck_box").checked);
});
};

/* S-11: 双复选框确认框 (开新聊天: 带走记忆 + 同时清除长期记忆)
 * innerHTML 契约同 confirmCheck：bodyHtml 由调用方保证已转义；labels/标题/okLabel 本体转义。
 * 巡检结论：唯一调用点（本文件 newChatSameRole 开新聊天）动态 CHAT.name 已 esc()，合规。 */
window.confirmCheck2 = (title, bodyHtml, labels, okLabel)=>{
return new Promise((resolve)=>{
const ov = document.createElement("div");
ov.className = "cfcheck";
ov.innerHTML = `<div class="cfbox"><div class="cfttl">${esc(title)}</div><div class="cfbody">${bodyHtml}</div>`
+ labels.map((l,i)=>`<label class="cfrow"><input type="checkbox" class="cfcheck2_box" data-i="${i}"${i===0?" checked":""}> ${esc(l)}</label>`).join("")
+ `<div class="cfbtns"><button class="btn ghost" id="cfcheck2_cancel">取消</button>`
+ `<button class="btn" id="cfcheck2_ok">${esc(okLabel||"确定")}</button></div></div>`;
document.body.appendChild(ov); mountModal(ov);
const done = (v)=>{ unmountModal(ov); resolve(v); };
ov.__motionClose = ()=>done(false);
ov.querySelector("#cfcheck2_cancel").onclick = ()=>done(null);
ov.onclick = (e)=>{ if(e.target === ov) done(null); };
ov.querySelector("#cfcheck2_ok").onclick = ()=>{
const boxes = ov.querySelectorAll(".cfcheck2_box");
done(Array.prototype.map.call(boxes, b=>!!b.checked));
};
});
};

/* P2-43：App 内统一弹窗组件。
 * 不用原生 alert()/confirm()/prompt()：系统弹窗样式不可控、和深墨鎏金语言割裂、
 * 在 Android WebView 里还会被系统主题染成浅色。这里复用已有的 .cfcheck/.cfbox
 * 遮罩弹窗（confirmCheck 同一套 DOM 与 CSS），只补三种调用形态。
 *   uiMessage(title, html)          -> Promise<void>          只读说明（长文自动滚动）
 *   uiConfirm(title, html, okLabel) -> Promise<boolean|null>  取消/遮罩/Esc = null
 *   uiPrompt(title, html, value, o) -> Promise<string|null>   取消 = null（空串是合法输入）
 * bodyHtml/footHtml 走 HTML（要支持 <br> 与链接）。P2 F-X9 契约写死：
 *   - bodyHtml 必须已转义，任何用户/导入/LLM 数据插值先过 esc()/escH()；
 *   - footHtml 是调用方拼好的按钮 HTML（内含值也必须 esc()）；
 *   - 弹窗本体保持 HTML 契约，不做二次转义（会破坏调用方排版/按钮）。
 * 2026-12-17 全仓调用点巡检：uiMessage/uiConfirm/uiPrompt 及直接 cfDialog 调用点逐条核对，
 * 未转义调用侧已修（fspk_preview 导入提示道具包 title、fspk_book 冲突 warning、
 * app_study_router 课程名、llm_ui 连接名、distill_macro 宏标签、app_saves 恢复失败 msg）；
 * 静态测试 test_security_p2d 与同轮巡检兜底。 */
function cfDialog(title, bodyHtml, footHtml, opts){
  opts = opts || {};
  /* 同一时刻只允许一个弹窗：并发调用（连点两个按钮、脚本批量触发）会把弹窗叠成三层，
     Esc 却只关最上面那层。屏幕上看到的是最新那个意图，所以先强制关掉旧的（按取消结算），
     再开新的 —— 保住最新意图，也保证 DOM 里永远只有一个 .cfcheck。 */
  const prev = document.querySelector(".cfcheck");
  if(prev && typeof prev.__forceClose === "function") prev.__forceClose();
  const ov = document.createElement("div");
  ov.className = "cfcheck";
  if(opts.z) ov.style.zIndex = opts.z; /* 锁屏(z-lock 120)之上的弹窗由调用方传 z 顶层 */
  ov.setAttribute("role", "dialog");
  ov.setAttribute("aria-modal", "true");
  ov.innerHTML = `<div class="cfbox"><div class="cfttl">${esc(title)}</div>`
    + `<div class="cfbody${opts.scroll ? " scroll" : ""}">${bodyHtml}</div>`
    + `<div class="cfbtns">${footHtml}</div></div>`;
  document.body.appendChild(ov); mountModal(ov);
  const done = (v)=>{
    if(ov.__closed) return;          /* 遮罩与 Esc 可能同时触发，只结算一次 */
    ov.__closed = true;
    unmountModal(ov);
    try{ document.removeEventListener("keydown", onKey, true); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    if(opts.onClose) opts.onClose(v);
  };
  ov.__forceClose = ()=>done();
  ov.__motionClose = ()=>done();
  const onKey = (e)=>{ if(e.key === "Escape") done(); };
  try{ document.addEventListener("keydown", onKey, true); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  ov.onclick = (e)=>{ if(e.target === ov) done(); };
  return { ov: ov, done: done };
}
window.uiMessage = (title, bodyHtml)=> new Promise((resolve)=>{
  const d = cfDialog(title, bodyHtml,
    `<button class="btn" id="cfmsg_ok">知道了</button>`,
    { scroll:true, onClose: ()=>resolve() });
  d.ov.querySelector("#cfmsg_ok").onclick = ()=>d.done();
});
window.uiConfirm = (title, bodyHtml, okLabel, opts)=> new Promise((resolve)=>{
  const d = cfDialog(title, bodyHtml,
    `<button class="btn ghost" id="cfy_no">取消</button>`
    + `<button class="btn" id="cfy_yes">${esc(okLabel||"确定")}</button>`,
    /* 结算值一律走 done(v)：取消/Esc/遮罩/被后来的弹窗顶掉都是无参 done() → null，
       确认走 done(true)。不要在 onclick 里再补一次 resolve —— done() 内部的
       onClose 已经先结算，后面那次会被静默丢弃，确认键就变成了"取消"。 */
    { scroll:true, z: (opts && opts.z) || 0, onClose: (v)=>resolve(v === undefined ? null : v) });
  d.ov.querySelector("#cfy_no").onclick = ()=>d.done();
  d.ov.querySelector("#cfy_yes").onclick = ()=>d.done(true);
});
window.uiPrompt = (title, bodyHtml, value, opts)=> new Promise((resolve)=>{
  opts = opts || {};
  const ph = opts.placeholder ? ` placeholder="${esc(opts.placeholder)}"` : "";
  const ml = !!opts.multiline;
  /* type/inputmode/maxlength 只对单行 input 生效; 缺省为空串, 生成 HTML 与旧版逐字一致 */
  const ty = (!ml && opts.type) ? ` type="${esc(opts.type)}"` : "";
  const im = (!ml && opts.inputmode) ? ` inputmode="${esc(opts.inputmode)}"` : "";
  const mx = (!ml && opts.maxlength != null) ? ` maxlength="${esc(String(opts.maxlength))}"` : "";
  const ac = (!ml && opts.type === "password") ? ` autocomplete="off"` : "";
  const d = cfDialog(title, bodyHtml
    + `<${ml ? "textarea" : "input"} class="cfinput" id="cfp_in"${ty}${im}${mx}${ac}${ph}${ml ? ` rows="${opts.rows||5}"` : ""}>`
    + `${ml ? esc(value == null ? "" : String(value)) : ""}</${ml ? "textarea" : "input"}>`,
    `<button class="btn ghost" id="cfp_no">取消</button>`
    + `<button class="btn" id="cfp_yes">${esc(opts.okLabel||"确定")}</button>`,
    { scroll:true, onClose: (v)=>resolve(v === undefined ? null : v) });
  const inp = d.ov.querySelector("#cfp_in");
  if(!ml) inp.value = value == null ? "" : String(value);
  const ok = ()=>d.done(inp.value);      /* 空串是合法输入，照原样回传 */
  d.ov.querySelector("#cfp_no").onclick = ()=>d.done();
  d.ov.querySelector("#cfp_yes").onclick = ok;
  /* 单行输入走回车提交，多行输入留给换行 —— 和聊天输入框的直觉一致 */
  if(!ml) inp.addEventListener("keydown", (e)=>{ if(e.key === "Enter"){ e.preventDefault(); ok(); } });
  try{ inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
});
/* Tier2 #9: 开新聊天 — 同一角色开新会话, 可选带走 Pin 与记忆。
 * 先自动备份当前聊天为存档, 再清空历史+记忆(可选恢复记忆快照), 空历史触发开场白。 */
window.newChatSameRole = async ()=>{
if(CHAT.mode !== "single") return;
if(typeof savesListBroken === "function" && savesListBroken()) return savesBrokenRefuse(); /* 打磨#8 */
/* S-11 (对标 Kindroid chat_break wipe_cascaded): 开新聊天可选同时清除长期记忆 */
const r = await confirmCheck2("开新聊天",
`和 <b>${esc(CHAT.name)}</b> 开启一段新的聊天？<br>当前聊天会自动备份为一条存档。`,
["带走 Pin 与记忆", "同时清除长期记忆"], "开新聊天");
if(r === null) return;
const ok = r[0], wipeMem = r[1];
const k = chatHistKey();
/* P0-13: 开新聊天与在飞流互斥，作废旧轮，防止旧流迟到把清空后的历史写回 */
try{ if(typeof cancelInFlightForMutation === "function") cancelInFlightForMutation(); else if(typeof abortStreaming === "function") abortStreaming(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
const def = new Date().toLocaleString("zh-CN",{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"});
const ss = getSaves();
let _bkHist = null;
try{ _bkHist = getHist(k); }catch(e){ rpToast("聊天记录读取失败，备份已中止"); return; }
const slot = {id: nextSaveId(ss), name: "自动备份 " + def, ts: Date.now(),
parentId: getBranchSrc()[k] || null,
history: _bkHist,
runtime: (typeof currentSaveRuntimeSnap === "function" ? currentSaveRuntimeSnap() : null),
mem: RP_MEM.get(CHAT.runId, CHAT.name),
single: currentSingleSnap(), host: (typeof currentGroupHostSnap === "function" ? currentGroupHostSnap() : null),
plot: getPlot()};
ss.push(slot);
const pruned = typeof savesPrune === "function" ? savesPrune(ss, slot.id) : 0;
try{ savesStoreSet(savesKey(), JSON.stringify(ss)); }
catch(e){ uiMessage("自动备份失败", "请先手动新建存档。"); return; }
/* 打磨#5: 开新聊天清历史清记忆,但世界线五键(情绪/认知图/世界模拟/羁绊簿/生活痕迹)
 * 仍留在同一 chatHistKey 下——新开局带旧线情绪(分片④「串味」同源病,读档侧已修、
 * 开新聊侧漏)。备份落盘后用空快照清本线五槽(restoreWorldlineSnap 自带失败回滚);
 * 清失败则撤销本次备份并中止,聊天记录/记忆原样。typeof 守卫:外部 harness 按名单
 * 抽取本函数时未必带 restoreWorldlineSnap(同 nextSaveId 教训),缺函数时降级不阻断。 */
if(typeof restoreWorldlineSnap === "function"){
let wlr5 = {ok: true};
try{
  const wlNow = (typeof currentWorldlineSnap === "function") ? currentWorldlineSnap() : null;
  wlr5 = restoreWorldlineSnap({v:1, emotionSubject: wlNow && wlNow.emotionSubject || "",
    emotion:null, epistemic:null, worldsim:null, bonds:null, lifesim:null});
}
catch(e){ wlr5 = {ok: false, err: e && e.message || String(e)}; }
if(wlr5 && wlr5.ok === false){
try{ savesStoreSet(savesKey(), JSON.stringify(getSaves().filter(x=>x.id !== slot.id))); }
catch(e){ console.warn('[fusheng]', e && e.message || e); }
uiMessage("开新聊天失败", "世界线状态重置失败（可能是存储空间不足），本次自动备份已撤销；聊天记录与记忆未清空。");
return;
}
}
let memSnap = null;
if(ok && !wipeMem){
const st = RP_MEM.get(CHAT.runId, CHAT.name) || {};
memSnap = {pinned: ((st.short||[]).filter(m=>m&&m.pin)),
profile3: st.profile3, event3: st.event3, record3: st.record3, mood: st.mood, migrated3: st.migrated3};
}
saveHist(k, []);
RP_MEM.clear(CHAT.runId, CHAT.name);
if(ok && !wipeMem && memSnap){
const st2 = RP_MEM.get(CHAT.runId, CHAT.name) || {};
st2.short = (memSnap.pinned||[]).slice();
st2.profile3 = memSnap.profile3; st2.event3 = memSnap.event3; st2.record3 = memSnap.record3;
st2.mood = memSnap.mood; st2.migrated3 = memSnap.migrated3;
st2.up_to = 0; st2.up_to_msg_id = null; st2.watermark = null;
RP_MEM.save(CHAT.runId, CHAT.name, st2);
}
setBranchSrc(k, slot.id);
if(pruned) notifySavesPruned(pruned);
LAST_STATS = null;
showChat();
};

window.newSaveSlot = async ()=>{
if(typeof savesListBroken === "function" && savesListBroken()) return savesBrokenRefuse(); /* 打磨#8 */
const def = new Date().toLocaleString("zh-CN",{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"});
const name = await uiPrompt("存档名称", "给当前进度起个名字：", "存档 " + def);
if(name === null) return;
/* Tier2 #9: 存档时可选是否带走 Pin 与记忆 (C.AI "Copy facts and Story Memory to new chat") */
const carry = CHAT.mode === "single" ? await confirmCheck("新建存档",
"是否把当前的记忆快照一起存入存档？<br>加载该存档时会恢复这些记忆。",
"带走 Pin 与记忆", "保存存档") : null;
if(CHAT.mode === "single" && carry === null) return;
const k = chatHistKey();
const ss = getSaves();
/* 打磨#2: 碰撞递增提取为 nextSaveId 共用 */
const id = nextSaveId(ss);
/* B5: 新建平行存档 = 关键操作，置脏：下一次退后台/启动的自动备份会把它带进包。
   这里只置脏不即时打包，避免每次点存档都把主线程拿去跑 collect+压缩。 */
try{ if(typeof RP_BACKUP_AUTO !== "undefined" && RP_BACKUP_AUTO && RP_BACKUP_AUTO.markDirty) RP_BACKUP_AUTO.markDirty("save"); }catch(e){ }
let _svHist = null;
try{ _svHist = getHist(k); }catch(e){ rpToast("聊天记录读取失败，存档已中止"); return; }
const slot = {id: id, name: (name||"").trim() || ("存档"+(ss.length+1)), ts: Date.now(),
parentId: getBranchSrc()[k] || null, /* P1-5: 记录分支来源 */
history: _svHist,
runtime: (typeof currentSaveRuntimeSnap === "function" ? currentSaveRuntimeSnap() : null),
mem: CHAT.mode === "single" ? (carry ? currentMemSnap() : null) : currentMemSnap(),
trav: currentTravSnap(), single: currentSingleSnap(), host: (typeof currentGroupHostSnap === "function" ? currentGroupHostSnap() : null),
plot: getPlot()};
ss.push(slot);
const pruned = typeof savesPrune === "function" ? savesPrune(ss, slot.id) : 0;
try{ savesStoreSet(savesKey(), JSON.stringify(ss)); }
catch(e){ uiMessage("存档失败", "存储空间不足，试试删除旧存档。"); return; }
setBranchSrc(k, id); /* 新存档成为当前分支位置, 下次存档继续从这里分叉 */
if(pruned) notifySavesPruned(pruned);
achvUnlock("save_1");
if(slot.parentId) achvUnlock("branch_1");
renderSaves();
};
window.loadSaveSlot = async (id)=>{
const sk = savesKey(), original = readSavesForUpdate(sk);
if(!original.ok) return savesBrokenRefuse();
const ss = original.list;
const s = ss.find(x=>x.id==id);
if(!s) return;
const k = chatHistKey();
let current = null;
try{ current = getHist(k); }catch(e){ rpToast("聊天记录读取失败，自动备份已中止"); return; }
let backup = null, pruned = 0;
if(current && current.length){
try{
const snapshotId = nextSaveId(ss);
const def = new Date().toLocaleString("zh-CN",{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"});
ss.push({id: snapshotId, name: "读档前自动备份 " + def, ts: Date.now(),
parentId: getBranchSrc()[k] || null,
history: current,
runtime: (typeof currentSaveRuntimeSnap === "function" ? currentSaveRuntimeSnap() : null),
mem: currentMemSnap(),
trav: currentTravSnap(), single: currentSingleSnap(), host: (typeof currentGroupHostSnap === "function" ? currentGroupHostSnap() : null),
plot: getPlot()});
/* 打磨#3: 被加载档马上要成为分支源(setBranchSrc),但此刻分支源还是旧值——
 * 若它是列表里最旧档,备份裁剪会把它误删(用户刚加载的档从故事树消失)。 */
__pruneKeepExtra = [s.id];
try{ if(typeof savesPrune === "function") pruned = savesPrune(ss, snapshotId); }
finally{ __pruneKeepExtra = []; }
const raw = JSON.stringify(ss);
savesStoreSet(sk, raw);
backup = {key:sk, before:original.raw, written:raw};
if(savesStoreGet(sk) !== raw) throw new Error("snapshot write verification failed");
}catch(e){ uiMessage("自动备份失败", "已中止加载。请先手动新建存档。" + undoSaveSnapshot(backup)); return; }
}
const legacyNote = CHAT.mode === "single" && !s.single ? "<br>此旧存档未包含好感、关系与场景快照，这些状态会保留当前值。" : "";
/* 旧存档无情绪/认知/羁绊/生活痕迹/世界模拟快照：回落保留当前值并明确提示（仿 legacyNote） */
const legacyWl = (CHAT.mode === "single" && s.single && !s.single.wl)
  ? "<br>此旧存档未包含情绪、认知图、羁绊与生活痕迹快照，这些状态会保留当前值。"
  : ((CHAT.mode === "traverse" && s.trav && !s.trav.wl)
  ? "<br>此旧存档未包含世界线状态快照（情绪/认知图/羁绊/生活痕迹），这些状态会保留当前值。" : "");
const backupNote = backup ? "\n当前进度已自动备份，可在平行存档中恢复。" : "";
const legacyRuntime = !s.runtime || s.runtime.v !== 1
  ? "<br>此旧存档未包含变量与裁定快照，本线变量、待释放裁定账及裁定审计将按空账恢复。" : "";
if(!(await uiConfirm("加载存档", `加载「${esc(s.name)}」？<br>当前聊天记录会被替换。${legacyNote}${legacyWl}${legacyRuntime}${backupNote.replace(/\n/g, "<br>")}`, "加载"))){
  const warning = undoSaveSnapshot(backup);
  if(warning) uiMessage("加载已取消", warning);
  return;
}
/* P0-13: 确认后先中止在飞流并作废旧轮；确认期间若切走会话也中止读档 */
try{ if(typeof cancelInFlightForMutation === "function") cancelInFlightForMutation(); else if(typeof abortStreaming === "function") abortStreaming(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(typeof chatHistKey === "function" && chatHistKey() !== k){ rpToast("当前聊天已切换，加载已取消。" + undoSaveSnapshot(backup)); return; }
const _loadHistBefore = JSON.parse(JSON.stringify(getHist(k)));
const _loadHistResult = saveHist(k, s.history || []);
if(_loadHistResult && _loadHistResult.ok === false){
  rpToast("历史保存失败，未加载存档"); return;
}
/* 世界线五键先恢复：写失败已回滚；历史失败已在上面中止 */
const runtimeBefore = typeof currentSaveRuntimeSnap === "function" ? currentSaveRuntimeSnap() : null;
let runtimeApplied = false;
const wlAbort = (msg, result)=>{
  try{ saveHist(k, _loadHistBefore); }catch(e){}
  if(runtimeApplied && typeof restoreSaveRuntimeSnap === "function"){
    if(!rollback.ok) result = Object.assign({}, result, {rollbackComplete:false});
  }
  const warning = undoSaveSnapshot(backup);
  const rollbackNote = warning || (result && result.rollbackComplete === false)
    ? "补偿回滚也有写入失败，部分状态可能未恢复；聊天记录未改动。"
    : "已回滚到加载前状态，未留下半状态；聊天记录未改动。";
  uiMessage("世界线状态恢复失败", esc(msg) + rollbackNote + warning);
};
if(typeof restoreSaveRuntimeSnap === "function"){
  const runtimeR = restoreSaveRuntimeSnap(s.runtime);
  if(!runtimeR.ok){ wlAbort("变量/裁定账快照写入失败（可能是存储空间不足），", runtimeR); return; }
  runtimeApplied = true;
}
let wlR = {ok: true};
if(CHAT.mode === "single") wlR = restoreSingleSnap(s);
if(wlR && wlR.ok === false){
  wlAbort("情绪/认知/羁绊/生活痕迹快照写入失败（可能是存储空间不足），", wlR);
  return;
}
if(CHAT.mode === "traverse") wlR = restoreSaveTrav(s);
if(wlR && wlR.ok === false){
  wlAbort("穿越世界线状态快照写入失败（可能是存储空间不足），", wlR);
  return;
}
/* 打磨#11: 单聊个别字段写失败不再炸掉读档,但要如实告知哪些保留了当前值 */
if(wlR && Array.isArray(wlR.failed) && wlR.failed.length)
  rpToastOnce("部分状态写入失败，已保留当前值：" + wlR.failed.join("、"));
/* Q2: 完整旧穿越档没有记忆及穿越快照，蓝图/世界状态已按旧线重置，
 * 记忆也须重建，不能配上未来剧透。仅在 UI 完整读档边界转成显式空快照；
 * 有 trav 的缺 mem 档、单聊及 load_save 命令仍遵循 Q18-6：缺字段保留。 */
const memorySlot = CHAT.mode === "traverse" && !s.trav && !Object.prototype.hasOwnProperty.call(s, "mem")
  ? {mem: null} : s;
restoreSaveMemory(memorySlot);
if(typeof restoreGroupHostSnap === "function") restoreGroupHostSnap(s);
try{ savePlot(s.plot === undefined ? null : s.plot); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
LAST_STATS = null;
setBranchSrc(k, s.id); /* P1-5: 加载后, 后续存档从这里分叉 */
if(pruned) notifySavesPruned(pruned);
showChat();
};
/* ============ Tier3-21: 长按 Rewind 回溯分支（对标 Talkie Rewind）============
 * 回溯到第 idx 条消息：之后的消息移入一个新分支存档（复用平行存档/分支机制，
 * parentId 链向当前分支源），当前聊天只保留到 idx。
 * 双上限（抄 Talkie 文案，中文化）：单次最多 20 条；仅支持近 7 天消息。 */
const REWIND_MAX = 20, REWIND_DAYS = 7;
/* ===== 回溯状态快照 (2026-12-13 单聊审计 P1-9) =====
 * 回溯/分支此前只回退聊天历史，记忆、好感、动态关系留在未来，角色会「记得未来」。
 * 解决：每轮发送前以当前最后一条 AI 消息为锚，记录该节点结算后的
 * 记忆快照 + 好感 + 动态关系；回溯时恢复到锚点快照，并裁掉之后的记录。
 * 只保留最近 30 个锚点（回溯单次上限 20 条消息，足够覆盖）；
 * 写入失败静默（存储配额满不能阻断发送）。 */
function stateJournalKey(){ return "nd_statejournal_" + chatHistKey(); }
function stateJournalRead(){
  try{
    const arr = JSON.parse(localStorage.getItem(stateJournalKey()) || "[]");
    return Array.isArray(arr) ? arr : [];
  }catch(e){ return []; }
}
function stateJournalWrite(arr){
  try{ localStorage.setItem(stateJournalKey(), JSON.stringify(arr)); }
  catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function cloneState(v){
  try{ return v == null ? v : JSON.parse(JSON.stringify(v)); }
  catch(e){ return null; }
}
/* 发送前快照：锚 = 当前最后一条 AI 消息；该消息结算后的状态即下一轮开始时的状态。 */
function captureStateSnapshot(h){
  try{
    if(!CHAT || CHAT.mode !== "single" || !Array.isArray(h) || !h.length) return false;
    if(typeof RP_MEM === "undefined" || typeof chatHistKey !== "function") return false;
    let last = null;
    for(let i = h.length - 1; i >= 0; i--)
      if(h[i] && h[i].role === "assistant"){ last = h[i]; break; }
    if(!last) return false;
    const mid = last.mid || last.id || last.ts;
    if(mid == null) return false;
    let mem = null, favor = null, rels = null, wl = null;
    try{ mem = cloneState(RP_MEM.get(CHAT.runId, CHAT.name)); }
    catch(e){ console.warn('[fusheng]', e && e.message || e); }
    try{
      if(typeof RP_WIRING !== "undefined" && RP_WIRING.favorOf)
        favor = RP_WIRING.favorOf(CHAT.runId, CHAT.name);
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    try{
      if(typeof AGENT_RELATIONS !== "undefined" && AGENT_RELATIONS.getDyn)
        rels = cloneState(AGENT_RELATIONS.getDyn(CHAT.runId, CHAT.name));
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    /* 分片④: 情绪/认知图/世界模拟/羁绊/生活痕迹一并入锚点快照 */
    try{ if(typeof currentWorldlineSnap === "function") wl = currentWorldlineSnap(); }
    catch(e){ console.warn('[fusheng]', e && e.message || e); }
    let arr = stateJournalRead().filter(e => e && String(e.mid) !== String(mid));
    arr.push({mid: String(mid), ts: Date.now(), mem: mem, wl: wl,
      favor: (typeof favor === "number" ? favor : null), relations: rels});
    if(arr.length > 30) arr = arr.slice(-30);
    stateJournalWrite(arr);
    return true;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); return false; }
}
/* 回溯到 idx：找 idx 及之前最近一条 AI 消息的锚点快照并恢复。 */
function restoreStateForRewind(h, idx){
  try{
    if(!CHAT || CHAT.mode !== "single" || !Array.isArray(h))
      return {restored: false, reason: "mode"};
    let j = idx;
    while(j >= 0 && (!h[j] || h[j].role !== "assistant")) j--;
    if(j < 0) return {restored: false, reason: "no-anchor"};
    const anchor = h[j], mid = anchor.mid || anchor.id || anchor.ts;
    if(mid == null) return {restored: false, reason: "no-id"};
    const arr = stateJournalRead();
    let pos = -1;
    for(let i = arr.length - 1; i >= 0; i--)
      if(arr[i] && String(arr[i].mid) === String(mid)){ pos = i; break; }
    if(pos < 0) return {restored: false, reason: "no-snapshot"};
    const snap = arr[pos];
    /* 分片④: 世界线五键先恢复；写失败已自行回滚，不动其它字段 */
    let wlRes = {ok: true, skipped: "legacy"};
    if(wlHas(snap, "wl") && snap.wl && typeof restoreWorldlineSnap === "function"){
      wlRes = restoreWorldlineSnap(snap.wl);
      if(wlRes && wlRes.ok === false) return {restored: false, reason: "wl-failed", rollbackComplete:wlRes.rollbackComplete};
    }
    if(Object.prototype.hasOwnProperty.call(snap, "mem")){
      try{
        if(snap.mem == null){ if(RP_MEM && RP_MEM.clear) RP_MEM.clear(CHAT.runId, CHAT.name); }
        else if(RP_MEM && RP_MEM.save) RP_MEM.save(CHAT.runId, CHAT.name, cloneState(snap.mem));
      }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    }
    if(typeof snap.favor === "number" && typeof RP_WIRING !== "undefined" && RP_WIRING.setFavor){
      try{ RP_WIRING.setFavor(CHAT.runId, CHAT.name, snap.favor); }
      catch(e){ console.warn('[fusheng]', e && e.message || e); }
    }
    if(Array.isArray(snap.relations) && typeof AGENT_RELATIONS !== "undefined" && AGENT_RELATIONS.setDyn){
      try{ AGENT_RELATIONS.setDyn(CHAT.runId, CHAT.name, cloneState(snap.relations) || []); }
      catch(e){ console.warn('[fusheng]', e && e.message || e); }
    }
    stateJournalWrite(arr.slice(0, pos + 1));
    return {restored: true, mid: String(mid), wl: wlRes};
  }catch(e){ console.warn('[fusheng]', e && e.message || e); return {restored: false, reason: "error"}; }
}
function rewindCheck(h, idx){
const tail = h.length - (idx + 1);
if(tail > REWIND_MAX) return {ok:false, code:"count", max:REWIND_MAX};
const m = h[idx];
const ts = m && m.ts;
if(ts && Date.now() - ts > REWIND_DAYS * 86400 * 1000)
return {ok:false, code:"age", days:REWIND_DAYS};
return {ok:true};
}
/* S-12 回溯点吸附 (对标 Kindroid rewind_messages): 单聊按"轮"回溯, 吸附到最近一条用户消息 */
function snapRewindIdx(h, idx){
let j = idx;
while(j > 0 && h[j] && h[j].role !== "user") j--;
return (h[j] && h[j].role === "user") ? j : idx;
}
window.rewindMsg = async (idx)=>{
const k = chatHistKey();
if(typeof savesListBroken === "function" && savesListBroken()) return savesBrokenRefuse(); /* 打磨#8 */
let h = null;
try{ h = getHist(k); }catch(e){ rpToast("聊天记录读取失败"); return; }
const m = h[idx]; if(!m) return;
if(CHAT.mode === "single") idx = snapRewindIdx(h, idx);
const chk = rewindCheck(h, idx);
if(!chk.ok){
if(chk.code === "count")
rpToast("单次最多只能回溯 " + chk.max + " 条消息。\n请选择更靠后的消息再回溯。");
else
rpToast("目前仅支持回溯近 " + chk.days + " 天内的消息。");
return;
}
const tail0 = h.slice(idx + 1);
if(!tail0.length){ rpToast("这条已经是最后一条消息，没有可回溯的内容。"); return; }
if(!(await uiConfirm("回溯到这条消息？", "之后 " + tail0.length + " 条消息将移入新分支，当前聊天只保留到这里。", "回溯"))) return;
/* P0-13: 确认后中止在飞流并作废旧轮；重读历史，确认期间新到的消息归入回溯分支而非被旧快照截掉 */
try{ if(typeof cancelInFlightForMutation === "function") cancelInFlightForMutation(); else if(typeof abortStreaming === "function") abortStreaming(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(typeof chatHistKey === "function" && chatHistKey() !== k){ rpToast("当前聊天已切换，回溯已取消"); return; }
try{ h = getHist(k); }catch(e){ rpToast("聊天记录读取失败"); return; }
if(!Array.isArray(h) || !h[idx]){ rpToast("消息已变化，请重新选择要回溯的位置"); return; }
/* 移入分支的是完整历史资产，不是失效的新回复链。
 * 分离消息对象，分支构造/失败路径都不得污染 getHist 的共享缓存。 */
const tail = JSON.parse(JSON.stringify(h.slice(idx + 1)));
if(!tail.length){ rpToast("这条已经是最后一条消息，没有可回溯的内容。"); return; }
const sk = savesKey(), original = readSavesForUpdate(sk);
if(!original.ok) return savesBrokenRefuse();
const ss = original.list;
/* 跨测试兼容: 外部 harness 按名单抽取函数,未必带 nextSaveId(如
 * test_singlechat_rewind_state.js 的清单);缺函数时内联同口径递增防碰撞。 */
const id = (typeof nextSaveId === "function") ? nextSaveId(ss)
  : (function(){ let i = Date.now(); while(ss.some(x=>x && String(x.id)===String(i))) i++; return i; })();
const nm = new Date().toLocaleString("zh-CN",{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"});
const forkShot = (typeof wlSnippet === "function" ? wlSnippet(h[idx], 12) : "");
const slot = {id: id, name: "回溯分支·" + (forkShot ? ("「" + forkShot + "」·") : "") + nm, ts: Date.now(),
parentId: getBranchSrc()[k] || null, /* 复用平行存档分支机制：链向当前分支源 */
history: tail,
runtime: (typeof currentSaveRuntimeSnap === "function" ? currentSaveRuntimeSnap() : null),
mem: CHAT.mode === "single" ? RP_MEM.get(CHAT.runId, CHAT.name) : null,
trav: (typeof currentTravSnap === "function" ? currentTravSnap() : null),
single: currentSingleSnap(), host: (typeof currentGroupHostSnap === "function" ? currentGroupHostSnap() : null),
plot: getPlot()};
ss.push(slot);
const pruned = typeof savesPrune === "function" ? savesPrune(ss, slot.id) : 0;
let snapshot = null;
try{
  const raw = JSON.stringify(ss);
  savesStoreSet(sk, raw);
  snapshot = {key:sk, before:original.raw, written:raw};
  if(savesStoreGet(sk) !== raw) throw new Error("snapshot write verification failed");
}catch(e){ uiMessage("存档失败", "分支快照未能保存，已中止回溯。" + undoSaveSnapshot(snapshot)); return; }
const stateR = restoreStateForRewind(h, idx);
if(stateR && stateR.reason === "wl-failed"){
  const warning = undoSaveSnapshot(snapshot);
  const note = warning || stateR.rollbackComplete === false
    ? "部分状态可能未恢复；聊天记录未改动。" + warning
    : "已回滚到回溯前状态，未留下半状态；聊天记录与分支存档均未改动。";
  try{ saveHist(k, h); }catch(e){}
  uiMessage("世界线状态恢复失败", "情绪/认知/羁绊/生活痕迹快照写入失败（可能是存储空间不足），" + note);
  return;
}
if(!stateR.restored && typeof revertMessageFavor === "function") tail.slice().reverse().forEach(revertMessageFavor);
const _rewindSave = saveHist(k, h.slice(0, idx + 1));
if(_rewindSave && _rewindSave.ok === false){
  undoSaveSnapshot(snapshot);
  uiMessage("回溯失败", "聊天记录保存失败，未改变当前聊天。");
  return;
}
try{ if(typeof syncVarReplayForChat === "function") syncVarReplayForChat(k); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(CHAT.mode === "group" && typeof RP_GROUP_HOST !== "undefined"){
  try{ RP_GROUP_HOST.reconcile(k, h.slice(0, idx + 1)); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
setBranchSrc(k, id);
if(pruned) notifySavesPruned(pruned);
if(slot.parentId) achvUnlock("branch_1");
rpToast("已回溯：之后 " + tail.length + " 条消息已移入新分支「" + slot.name + "」，可在「平行存档」里查看或加载。"
  + (stateR && stateR.restored
      ? ("记忆/好感/关系已回退到该节点。"
        + (stateR.wl && stateR.wl.ok && !stateR.wl.skipped
            ? "情绪/认知/羁绊/生活痕迹已一并回退。"
            : (stateR.wl && stateR.wl.skipped === "legacy"
                ? "（该节点旧快照未含情绪/认知/羁绊/生活痕迹，这些状态保留当前值）" : "")))
      : (stateR && stateR.reason === "wl-failed"
          ? "（世界线状态写入失败已回滚，未留下半状态；记忆/关系未回退）"
          : "（该节点没有状态快照，好感已按消息撤销；记忆/关系未回退）")));
try{ renderChat(false, {noAnim:true}); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
};
window.renameSaveSlot = async (id)=>{
if(typeof savesListBroken === "function" && savesListBroken()) return savesBrokenRefuse(); /* 打磨#8 */
const ss = getSaves();
const s = ss.find(x=>x.id==id);
if(!s) return;
const name = await uiPrompt("重命名存档", "存档名称", s.name||"");
if(name === null) return;
/* 打磨#4: 弹窗挂起期间列表可被并发写者改动(退后台自动备份落盘/其它入口删除)。
 * 旧代码把 await 前的陈旧列表整体回写:新增档被盖掉、已删档被复活。
 * 确认后重读列表按 id 定位再写;目标已不存在则明确提示,不写盘。 */
const ss2 = getSaves();
const s2 = ss2.find(x=>x.id==id);
if(!s2){ rpToastOnce("存档已不存在，改名未保存"); renderSaves(); return; }
s2.name = (name||"").trim() || s2.name;
/* P2-14: 存档重命名写失败必须让用户知道，否则以为改了其实没改 */
try{ savesStoreSet(savesKey(), JSON.stringify(ss2)); }
catch(e){ rpToastOnce(isQuotaErr(e) ? "存储空间已满，存档名未保存" : "存档名保存失败"); return; }
renderSaves();
};
/* 删除不能把读取失败当成空表，也不能在校验期间写回修复镜像。 */
function readSavesForUpdate(key, previous){
try{
  let raw = typeof RP_STORE !== "undefined" ? RP_STORE.getSync(key) : null;
  let list, brokenMirror;
  if(raw != null){
    try{ list = JSON.parse(raw); }catch(e){ /* 下方判断是否允许使用本地副本 */ }
    if(!Array.isArray(list)){
      // 仅兼容弹窗前已损坏且未变化的镜像；新损坏时不能拿旧副本覆盖。
      if(previous && previous.brokenMirror !== raw) return {ok:false};
      brokenMirror = raw;
    }
  }
  if(raw == null || brokenMirror != null){
    raw = localStorage.getItem(key);
    list = raw == null || raw === "" ? [] : JSON.parse(raw);
  }
  if(!Array.isArray(list) || !list.every(x=>x && (Number.isFinite(x.id) || (typeof x.id === "string" && x.id.trim())))) return {ok:false};
  return {ok:true, list, raw, brokenMirror};
}catch(e){ console.warn('[fusheng]', e && e.message || e); return {ok:false}; }
}
window.delSaveSlot = async (id)=>{
const key = savesKey();
const before = readSavesForUpdate(key);
if(!before.ok) return savesBrokenRefuse();
const s = before.list.find(x=>x.id==id);
if(!s){ rpToastOnce("存档已不存在，删除已中止"); return; }
if(!(await uiConfirm("删除存档", `删除存档「${esc(s.name)}」？`, "删除"))) return;
if(key !== savesKey()){ rpToastOnce("聊天已切换，删除已中止"); return; }
const current = readSavesForUpdate(key, before);
if(!current.ok) return savesBrokenRefuse();
const remaining = current.list.filter(x=>x.id!=id);
if(remaining.length === current.list.length){ rpToastOnce("存档已不存在，删除已中止"); return; }
if(remaining.length !== current.list.length - 1) return savesBrokenRefuse();
try{ savesStoreSet(key, JSON.stringify(remaining)); }
catch(e){ rpToastOnce(isQuotaErr(e) ? "存储空间已满，存档未删除" : "存档删除失败"); return; }
/* P1-5: 删掉的是当前分支源 -> 清掉, 避免新存档挂到悬空节点 */
const k = chatHistKey();
if(getBranchSrc()[k]==id){ const m = getBranchSrc(); delete m[k]; try{localStorage.setItem(BRANCH_KEY, JSON.stringify(m));}catch(e){ console.warn('[fusheng]', e && e.message || e); } }
renderSaves();
};
/* ============ Persona: 全局用户人设 + 按聊天覆盖 ============ */
window.personaEditor = (scope, from)=>{
const isOverride = !!scope;
const p = (isOverride ? RP_PERSONA.getOverride(scope) : RP_PERSONA.getGlobal()) || {name:"", desc:"", extra:"", called:""};
__backAction = ()=>{ from==="settings" ? showSettings() : showChat(); };
document.body.classList.remove("chatmode","immersive"); /* P2-1: 切页同时清 immersive, 不留残 */
titleEl.innerHTML = icon("user")+" 我的人设";
subEl.textContent = isOverride ? "仅本次聊天生效（覆盖全局人设）" : "全局生效：以后所有聊天都会告诉 AI 你是谁";
view.innerHTML = `<button class="back" onclick="__backAction()">${icon("back")} 返回</button>
<div class="field"><label>称呼 / 名字${RP_AIFILL.btn("p_name","玩家名字","2~4个字的名字或昵称","RP 应用的玩家人设")}</label>
<input id="p_name" placeholder="希望 AI 怎么称呼你" value="${esc(p.name||"")}" oninput="tokCount(['p_name','p_called','p_desc','p_extra'],'p_tok')"></div>
<div class="field"><label>TA 怎么称呼我${RP_AIFILL.btn("p_called","AI 对玩家的专属称呼","如：主人、小可爱、林先生，2~6个字","RP 应用的玩家人设")}</label>
<input id="p_called" placeholder="如：主人、小可爱、林先生（TA 对你的专属称呼）" value="${esc(p.called||"")}" oninput="tokCount(['p_name','p_called','p_desc','p_extra'],'p_tok')"></div>
<div class="field"><label>自我描述${RP_AIFILL.btn("p_desc","玩家自我描述","年龄、职业、性格、说话习惯，2~4句话，第一人称","RP 应用的玩家人设")}</label>
<textarea id="p_desc" rows="4" placeholder="年龄、职业、性格、说话习惯……" oninput="tokCount(['p_name','p_called','p_desc','p_extra'],'p_tok')">${esc(p.desc||"")}</textarea></div>
<div class="field"><label>补充说明（可选）${RP_AIFILL.btn("p_extra","玩家补充偏好","希望 AI 记住的偏好、和角色的关系设定，2~3句话","RP 应用的玩家人设")}</label>
<textarea id="p_extra" rows="3" placeholder="希望 AI 记住的偏好、你们的关系设定……" oninput="tokCount(['p_name','p_called','p_desc','p_extra'],'p_tok')">${esc(p.extra||"")}</textarea></div>
<div class="tokline" id="p_tok"></div>
<div class="btnrow"><button class="btn" onclick="savePersonaUI(${isOverride?`'${jq(scope)}`:"null"},'${jq(from)}')">保存</button>
<button class="btn ghost" onclick="importStPersona()">导入 ST 人设</button>
<button class="btn ghost" onclick="exportStPersonaUI()">导出 ST 人设</button>
${isOverride && RP_PERSONA.getOverride(scope) ? `<button class="btn ghost" onclick="RP_PERSONA.saveOverride('${jq(scope)}',null);__backAction()">清除本次覆盖</button>` : ""}
</div>
<div class="hint">保存后，人设会以【玩家人设】段注入每轮 prompt，紧跟在角色身份说明之后。</div>
<div style="height:40px"></div>`;
tokCount(['p_name','p_called','p_desc','p_extra'],'p_tok');
window.scrollTo(0,0);
};
window.savePersonaUI = (scope, from)=>{
const p = {name: document.getElementById("p_name").value.trim(),
           called: document.getElementById("p_called").value.trim(),
           desc: document.getElementById("p_desc").value.trim(),
           extra: document.getElementById("p_extra").value.trim()};
if(scope) RP_PERSONA.saveOverride(scope, p); else RP_PERSONA.saveGlobal(p);
__backAction();
};
/* ST 人设导入: 解析后填入表单(不自动保存), 点保存生效; 批量文件取第一个并提示 */
window.importStPersona = ()=>{
const inp = document.createElement("input");
inp.type = "file"; inp.accept = ".json,application/json";
inp.onchange = ()=>{
const f = inp.files[0]; if(!f) return;
/* F-D1: 人设 JSON 只需要几十 KB，2MB 上限留足余量 */
readFileLimited(f, 2 * 1024 * 1024, "text").then((text)=>{
try{
const arr = RP_PERSONA.stPersonaParse(JSON.parse(text));
const p0 = arr[0];
document.getElementById("p_name").value = p0.name;
document.getElementById("p_called").value = p0.called;
document.getElementById("p_desc").value = p0.desc;
document.getElementById("p_extra").value = p0.extra;
tokCount(["p_name","p_called","p_desc","p_extra"], "p_tok");
rpToast(arr.length > 1 ? `共 ${arr.length} 个人设，已填入「${p0.name}」，点保存生效` : `已填入人设「${p0.name}」，点保存生效`);
}catch(e){ rpToast("解析失败: " + e.message); }
}).catch((e)=>{ rpToast("导入失败: " + ((e && e.message) || e)); });
};
inp.click();
};
/* ST 人设导出: 读当前表单, {name, description, title, called, avatar} */
window.exportStPersonaUI = ()=>{
const g = (id)=>{ const el = document.getElementById(id); return el ? el.value.trim() : ""; };
const p = {name: g("p_name"), called: g("p_called"), desc: g("p_desc"), extra: g("p_extra")};
if(!p.name && !p.desc && !p.extra && !p.called){ rpToast("人设为空，先填写再导出"); return; }
downloadJson("persona_st.json", RP_PERSONA.stPersonaExport(p));
rpToast("已导出 ST 人设");
};
/* ============ 角色卡 PNG 导出 + 分享 ============ */
window.exportCard = async (id)=>{
try{
const c = RP_WRITER.getCustomChars(true).find(item=>item && item.id===id);
if(!c){ rpToast("卡片不存在"); return; }
/* 安全 P1 F-E2: 「包含 Soul 记忆」默认关, 仅用户显式确认才带出私有记忆 */
const hasMem = !!(c.extensions && c.extensions.soul && (c.extensions.soul.memory || c.extensions.soul.trajectory));
const includeSoulMemory = hasMem && !!(await uiConfirm("包含 Soul 记忆？", "是否在导出/分享的角色卡中包含 Soul 私有记忆（长期记忆与轨迹）？默认不包含；点「包含记忆」才会带出。", "包含记忆"));
const r = await RP_CARDEXPORT.exportAndShare(c, {includeSoulMemory});
if(r.shared){ rpToast("已调起系统分享"); return; }
__backAction = ()=>showWriter();
document.body.classList.remove("chatmode","immersive"); /* P2-1: 切页同时清 immersive, 不留残 */
titleEl.textContent = "角色卡 PNG"; subEl.textContent = c.name;
view.innerHTML = `<button class="back" onclick="showWriter()">${icon("back")} 返回</button>
<div class="card" style="text-align:center"><img src="${esc(r.dataUrl)}" style="max-width:100%;border-radius:8px" alt="角色卡"></div>
<div class="btnrow"><button class="btn" onclick="copyText(document.getElementById('cardjson').value);rpToast('卡片 JSON 已复制')">复制卡片 JSON</button></div>
<textarea id="cardjson" style="display:none">${esc(r.json)}</textarea>
<div class="hint">PNG 内已嵌入 Tavern v2 卡数据，可直接导入 SillyTavern。</div>
<div style="height:40px"></div>`;
window.scrollTo(0,0);
}catch(e){ rpToast("导出失败：" + (e && e.message || e)); }
};
