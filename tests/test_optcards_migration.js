/* 剧情选项卡默认开 + 存量迁移（2026-12-13）
 * 用户真机反馈「还是没有剧情选项」：旧默认 false 被存量配置里保存的 false 永久盖住。
 * 迁移策略：
 *   - 新装 / 配置里没有 optCards：getRpCfg 默认 true；
 *   - 存量 false 且没有 _migOptCardsOn：一次性翻为 true（无法回溯区分从未改过与主动关掉，
 *     这是已知取舍，设置页文案与报告都披露）；
 *   - 迁移后主动关掉会连同标记一起保存，重载不再翻回。
 * 负例优先：修复前默认 false、无迁移函数，本文件应红。
 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const coreSrc = fs.readFileSync(WWW + "/js/app_chat_core.js", "utf8");

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

function loadCore(seed){
  const store = {};
  if(seed) store["nd_rp_cfg_v1"] = JSON.stringify(seed);
  const localStorage = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; },
  };
  const ctx = { console, localStorage, setTimeout, clearTimeout, setInterval: () => 0, clearInterval(){} };
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(coreSrc, ctx, { filename: "app_chat_core.js" });
  return { ctx, store };
}

const fresh = loadCore(null);
t("无存量时默认 optCards=true", vm.runInContext("getRpCfg().optCards", fresh.ctx) === true);
t("无存量时不落盘", Object.keys(fresh.store).length === 0);

const oldFalse = loadCore({ optCards:false, temperature:0.8 });
t("老用户存过 false -> 一次性翻为 true", vm.runInContext("getRpCfg().optCards", oldFalse.ctx) === true);
t("迁移不碰其它字段", JSON.parse(oldFalse.store["nd_rp_cfg_v1"]).temperature === 0.8);
t("迁移标记 _migOptCardsOn 写入", JSON.parse(oldFalse.store["nd_rp_cfg_v1"])._migOptCardsOn === 1);

const optedOut = loadCore({ optCards:false, _migOptCardsOn:1 });
t("主动关闭带标记 -> 不再翻回", vm.runInContext("getRpCfg().optCards", optedOut.ctx) === false);

const storedOn = loadCore({ optCards:true });
t("存量 true 保持 true", vm.runInContext("getRpCfg().optCards", storedOn.ctx) === true);

/* 迁移后用户主动关掉（命令层/设置页的 getRpCfg -> 改 -> saveRpCfg 路径） */
vm.runInContext("var _c = getRpCfg(); _c.optCards = false; saveRpCfg(_c);", oldFalse.ctx);
t("迁移后主动关掉能保存为 false", vm.runInContext("getRpCfg().optCards", oldFalse.ctx) === false);
t("主动关掉后迁移标记仍在", JSON.parse(oldFalse.store["nd_rp_cfg_v1"])._migOptCardsOn === 1);
const reloaded = loadCore(JSON.parse(oldFalse.store["nd_rp_cfg_v1"]));
t("重载后主动关闭不被迁移翻回", vm.runInContext("getRpCfg().optCards", reloaded.ctx) === false);

console.log(`\noptcards_migration: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
