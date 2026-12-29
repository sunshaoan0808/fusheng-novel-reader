/* PF-5a 聊天归档核心：saveHist 超 80 条把旧消息追加进 nd_chatarc_<聊天键>。
 * 抽取方式沿用 tests/test_gethist_fallback.js：按源码段抽出 saveHist 单独执行
 * （saveHist 自身要求自包含：哈希/去重键均内联，不依赖模块级 helper）。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const { appSource } = require("./lib_appsrc.js");
const src = appSource(WWW);

function extract(src, name){
  const pats = [
    "(?:let|const|var)\\s+" + name + "\\s*=\\s*\\([^)]*\\)\\s*=>",
  ];
  for(const p of pats){
    const m = src.match(new RegExp(p));
    if(!m) continue;
    let j = src.indexOf("{", m.index), depth = 0;
    for(let k = j; k < src.length; k++){
      if(src[k] === "{") depth++;
      else if(src[k] === "}"){ depth--; if(!depth) return src.slice(m.index, k + 1); }
    }
  }
  throw new Error("not found: " + name);
}
const SAVE_SRC = extract(src, "saveHist");

/* 独立沙盒：localStorage / RP_STORE / toast 全可控 */
function mkEnv(opts){
  opts = opts || {};
  const store = {};
  const localStorage = {
    getItem: (k)=> (k in store ? store[k] : null),
    setItem: (k, v)=>{
      if(opts.failArc && String(k).indexOf("nd_chatarc_") === 0) {
        const e = new Error("quota"); e.name = "QuotaExceededError"; throw e;
      }
      store[k] = String(v);
    },
    removeItem: (k)=>{ delete store[k]; },
  };
  const MEM = {};
  const arcWrites = [];
  const toasts = [];
  const RP_STORE = {
    cacheGet: (k)=> (k in MEM ? MEM[k] : null),
    cacheSet: (k, v)=>{ MEM[k] = String(v); },
    getSync: (k)=>(k in MEM ? MEM[k] : (k in store ? store[k] : null)),
    syncBig: (k, v)=>{ if(String(k).indexOf("nd_chatarc_") === 0) arcWrites.push([k, String(v)]); },
  };
  const ctx = { console, localStorage, RP_STORE, store, MEM, arcWrites, toasts,
    __toastOnceAt: {},
    isQuotaErr: (e)=> !!e && (e.code === 22 || e.code === 1014 ||
      e.name === "QuotaExceededError" || e.name === "NS_ERROR_DOM_QUOTA_REACHED"),
    rpToast: (m)=>{ toasts.push(String(m)); },
    rpToastOnce: function(m){ toasts.push(String(m)); },
  };
  vm.createContext(ctx);
  vm.runInContext(SAVE_SRC, ctx);
  return { E: (code)=>vm.runInContext(code, ctx), store, MEM, arcWrites, toasts, ctx };
}

let pass = 0, fail = 0;
const T = (name, cond)=>{ if(cond){ pass++; } else { fail++; console.log("FAIL:", name); } };

const K = "nd_chat_r1_林黛玉";
const ARC = "nd_chatarc_" + K;
const mkMsgs = (n, withMid)=>{
  const out = [];
  for(let i = 1; i <= n; i++){
    const m = { role: i % 2 ? "user" : "assistant", content: "m" + i, ts: 1700000000000 + i };
    if(withMid) m.mid = "m" + i;
    out.push(m);
  }
  return out;
};

/* 场景1: 2000 条（带 mid）→ 保留最后 80，归档前 1920，顺序不乱 */
{
  const env = mkEnv();
  env.ctx.__in = mkMsgs(2000, true);
  env.E(`__r = saveHist(${JSON.stringify(K)}, __in)`);
  const r = env.E("__r");
  T("2000 条：kept=80 dropped=1920", r.kept === 80 && r.dropped === 1920);
  T("2000 条：archived=1920 且 archivedOk", r.archived === 1920 && r.archivedOk === true);
  T("归档键前缀 nd_chatarc_<聊天键>", r.archiveKey === ARC);
  const kept = JSON.parse(env.store[K]);
  T("历史只留最新 80 条", kept.length === 80);
  T("保留窗口从 m1921 开始到 m2000", kept[0].content === "m1921" && kept[79].content === "m2000");
  const arc = JSON.parse(env.store[ARC]);
  T("归档为 JSON 数组 1920 条", Array.isArray(arc) && arc.length === 1920);
  T("归档顺序 = 原顺序（m1..m1920）", arc[0].content === "m1" && arc[1919].content === "m1920");
  T("归档成功 toast 用『已归档』文案",
    env.toasts.some((t)=>t.indexOf("更早的消息已归档") >= 0));
  T("归档写后同步了 RP_STORE（cacheSet/syncBig）",
    env.MEM[ARC] === env.store[ARC] && env.arcWrites.length === 1 &&
    JSON.parse(env.arcWrites[0][1]).length === 1920);
}

/* 场景2: 同一批 2000 条再 save 一次 → 不重复归档 */
{
  const env = mkEnv();
  env.ctx.__in = mkMsgs(2000, true);
  env.E(`saveHist(${JSON.stringify(K)}, __in)`);
  env.E(`__r2 = saveHist(${JSON.stringify(K)}, __in)`);
  const r2 = env.E("__r2");
  T("重复保存不新增归档（archived=0）", r2.archived === 0 && r2.archivedOk === true);
  const arc = JSON.parse(env.store[ARC]);
  T("重复保存后归档仍 1920 条且无重复", arc.length === 1920 &&
    new Set(arc.map((m)=>m.mid)).size === 1920);
  T("重复保存后顺序不变", arc[0].content === "m1" && arc[1919].content === "m1920");
}

/* 场景3: 无 mid 的老消息按 ts+role+content 前 80 字去重 */
{
  const env = mkEnv();
  env.ctx.__in = mkMsgs(2000, false);
  env.E(`saveHist(${JSON.stringify(K)}, __in)`);
  env.E(`__r3 = saveHist(${JSON.stringify(K)}, __in)`);
  const arc = JSON.parse(env.store[ARC]);
  T("无 mid 消息同样归档 1920 且不重复", arc.length === 1920 &&
    arc[0].content === "m1" && arc[1919].content === "m1920");
  const r3 = env.E("__r3");
  T("无 mid 重复保存 archived=0", r3.archived === 0 && r3.archivedOk === true);
}

/* 场景4: 增量追加（200→300 条）不覆盖已有归档，仍按原顺序拼 */
{
  const env = mkEnv();
  env.ctx.__in = mkMsgs(200, true);
  env.E(`saveHist(${JSON.stringify(K)}, __in)`);
  env.ctx.__in = mkMsgs(300, true);
  env.E(`saveHist(${JSON.stringify(K)}, __in)`);
  const arc = JSON.parse(env.store[ARC]);
  T("增量归档拼成 m1..m220（220 条）", arc.length === 220 &&
    arc[0].content === "m1" && arc[219].content === "m220");
  T("增量后旧归档未被覆盖", arc[119].content === "m120");
}

/* 场景5: 归档写失败 → 可见 toast，且返回值不假装成功 */
{
  const env = mkEnv({ failArc: true });
  env.ctx.__in = mkMsgs(200);
  env.E(`__rf = saveHist(${JSON.stringify(K)}, __in)`);
  const r = env.E("__rf");
  T("归档写失败 archivedOk=false", r.archivedOk === false);
  T("归档写失败 archived=0（不虚报条数）", r.archived === 0);
  T("归档写失败有可见 toast", env.toasts.some((t)=>t.indexOf("归档失败") >= 0));
  T("归档写失败不写假成功文案", !env.toasts.some((t)=>t.indexOf("已归档") >= 0));
  T("归档写失败时归档键不存在（没有半截数据）", !(ARC in env.store));
}

/* 场景6: 未超上限 → 不产生归档，archivedOk 仍为 true */
{
  const env = mkEnv();
  env.ctx.__in = mkMsgs(80, true);
  env.E(`__r6 = saveHist(${JSON.stringify(K)}, __in)`);
  const r = env.E("__r6");
  T("80 条不归档 archived=0 archivedOk=true", r.archived === 0 && r.archivedOk === true);
  T("80 条不写归档键", !(ARC in env.store));
}

for(const reason of ['LS','file','idb']){
  const {ctx,store,arcWrites,E}=mkEnv();
  const raw='[{"mid":"old"}]';
  store[ARC]=raw;
  ctx.__in=mkMsgs(81,true);
  const read=ctx.localStorage.getItem;
  ctx.RP_STORE.getSync=()=>null;
  if(reason==='LS') ctx.localStorage.getItem=k=>{if(k===ARC) throw Error('denied'); return read(k);};
  else ctx.RP_STORE.getSyncStrict=()=>{throw Error(reason);};
  E(`saveHist(${JSON.stringify(K)}, __in)`);
  T(reason+' 不覆盖也不截断',store[ARC]===raw && !arcWrites.length && JSON.parse(store[K]).length===81);
  ctx.localStorage.getItem=read;
  ctx.RP_STORE.getSyncStrict=read;
  E(`saveHist(${JSON.stringify(K)}, __in)`);
  T(reason+' 恢复后追加',JSON.parse(store[ARC]).length===2 && arcWrites.length===1);
}
console.log(`pf5_chatarc: pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
