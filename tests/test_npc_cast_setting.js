/* S6 配角调度设置页开关回归（2026-12-12；2026-12-13 改默认开）。
 * 本测试钉住「设置页可见开关 + 落盘持久化 + 真控制导演 NPC 链路」。
 * 覆盖：中文白话说明、保存组归属、saveRpCfgUI 读写、getRpCfg 默认开、
 *      存量 false 一次性迁移（带标记后尊重用户关闭）、director.gcfg 读到
 *      同一份配置并据此丢弃/保留点名。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

function mkStore() {
  const m = {};
  return {
    getItem: k => (k in m ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; },
    clear: () => { for (const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null,
    get length() { return Object.keys(m).length; }
  };
}

let pass = 0, fail = 0;
const t = (name, fn) => {
  try { if (typeof fn === "function") fn(); else assert(fn); pass++; }
  catch (e) { fail++; console.log("FAIL:", name, "—", e.message); }
};

/* ---- 设置页接线（app.js 是设置页宿主；不抬行数闸） ---- */
const app = fs.readFileSync(WWW + "/app.js", "utf8");
t("设置页有 npcCast 勾选框", () => assert(app.indexOf('id="r_dir_npccast"') >= 0));
t("开关带中文白话说明：开=导演可点名剧本群像配角出场",
  () => assert(/开=导演可点名剧本群像配角出场/.test(app)));
t("开关归入导演保存组", () => assert(/btn_save_rp_dir[^\]]*r_dir_npccast/.test(app)));
t("保存 RP 设置时写入 npcCast，缺元素时默认开", () => assert(/npcCast:\$\("#r_dir_npccast"\)\?\$\("#r_dir_npccast"\)\.checked:true/.test(app)));
t("设置页回填 npcCast 状态", () => assert(/getElementById\("r_dir_npccast"\)\.checked = rc\.npcCast/.test(app)));
t("保存时带回迁移标记，关掉后不被再翻回开", () => assert(/_migNpcCastOn:_mig\._migNpcCastOn/.test(app)));
t("首次保存即补迁移标记（新装用户关掉后不被翻回）", () => assert(/if\(_mig\._migNpcCastOn === undefined\) _mig\._migNpcCastOn = 1/.test(app)));

/* ---- 配置默认开 + 持久化 ---- */
const store = mkStore();
const ctx = { console, JSON, Math, Date, localStorage: store,
  RP_NET: { complete: async () => ctx.__reply || "{}" },
  RP_WORLDSIM: { get: () => null,
    ensure: () => ({ mode: "ancient", era: "乾隆", y: 15, m: 3, d: 12, min: 540, wx: 0, places: [{ id: "p", name: "大观园" }] }),
    fmtTime: () => "乾隆十五年三月十二日 巳时初", weatherName: () => "晴", curPlace: () => ({ name: "大观园" }) } };
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/js/app_chat_core.js", "utf8"), ctx, { filename: "js/app_chat_core.js" });
vm.runInContext(fs.readFileSync(WWW + "/rp/director.js", "utf8"), ctx, { filename: "rp/director.js" });
const D = ctx.RP_DIRECTOR;

t("getRpCfg 默认 npcCast=true", vm.runInContext("getRpCfg().npcCast", ctx) === true);
vm.runInContext('localStorage.setItem("nd_rp_cfg_v1", JSON.stringify({directorTier:"full"}))', ctx);
t("老配置没有该键时跟随默认开", vm.runInContext("getRpCfg().npcCast", ctx) === true && D.gcfg().npcCast === true);

vm.runInContext('saveRpCfg(Object.assign(getRpCfg(), {npcCast:true}))', ctx);
t("saveRpCfg 后 getRpCfg 读回 true", vm.runInContext("getRpCfg().npcCast", ctx) === true);
t("落盘键里确实有 npcCast:true", JSON.parse(store.getItem("nd_rp_cfg_v1")).npcCast === true);
t("director.gcfg 读到同一开关", D.gcfg().npcCast === true);

/* ---- 存量 false 的一次性迁移（老用户已存 false 的处理口径） ---- */
function loadCoreWith(seed){
  const s = mkStore();
  if(seed) s.setItem("nd_rp_cfg_v1", JSON.stringify(seed));
  const c = { console, JSON, Math, Date, localStorage: s };
  c.window = c; c.globalThis = c;
  vm.createContext(c);
  vm.runInContext(fs.readFileSync(WWW + "/js/app_chat_core.js", "utf8"), c, { filename: "js/app_chat_core.js" });
  return { ctx: c, store: s };
}
const migOff = loadCoreWith({ directorTier: "full", npcCast: false });
t("存量 false 无标记：启动时一次性迁移为开", vm.runInContext("getRpCfg().npcCast", migOff.ctx) === true);
t("迁移写 _migNpcCastOn 标记", JSON.parse(migOff.store.getItem("nd_rp_cfg_v1"))._migNpcCastOn === 1);
const migKept = loadCoreWith({ directorTier: "full", npcCast: false, _migNpcCastOn: 1 });
t("已有迁移标记：设置页关掉的 false 保持", vm.runInContext("getRpCfg().npcCast", migKept.ctx) === false);
const migNoKey = loadCoreWith({ directorTier: "full" });
t("老配置没有该键：默认开且写标记",
  vm.runInContext("getRpCfg().npcCast", migNoKey.ctx) === true &&
  JSON.parse(migNoKey.store.getItem("nd_rp_cfg_v1"))._migNpcCastOn === 1);

/* ---- 真控制 S6：关=导演点名丢弃；开=保留 ---- */
const chat = fs.readFileSync(WWW + "/rp/chat.js", "utf8");
t("S6 可调度名单由 cfg.npcCast 门控", /var castSched = cfg\.npcCast \?/.test(chat));

const O = () => ({ cfg: { base: "b", key: "k", model: "m" }, history: [], hint: {},
  cardBrief: "群聊", castNames: ["张三"], castList: [{ name: "张三", brief: "账房先生" }] });

(async () => {
  store.clear();
  /* 迁移只在启动时跑一次；这里直接写 false 模拟用户在设置页关掉后落盘，
   * 本轮不得再被迁移逻辑翻回开。 */
  vm.runInContext('localStorage.setItem("nd_rp_cfg_v1", JSON.stringify({directorTier:"full", npcCast:false, _migNpcCastOn:1}))', ctx);
  ctx.__reply = '{"pacing":"continue","beat":"风声","npc":[{"name":"张三","intent":"递茶"}]}';
  await D.onUserMessage("g-off", O());
  t("开关关：导演点名被丢弃", D.getNpc("g-off").length === 0);

  store.clear();
  vm.runInContext('localStorage.setItem("nd_rp_cfg_v1", JSON.stringify({directorTier:"full", npcCast:true}))', ctx);
  ctx.__reply = '{"pacing":"continue","beat":"风声","npc":[{"name":"张三","intent":"递茶"}]}';
  await D.onUserMessage("g-on", O());
  t("开关开：导演点名进入 S6 链路", D.getNpc("g-on").length === 1 && D.getNpc("g-on")[0].name === "张三");

  console.log(`npc_cast_setting: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
