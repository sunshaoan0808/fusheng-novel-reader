/* S3 存储层回归：剧本包 cast 分区 + 收纳层级。
 * 覆盖：cast 增删、老包 getCast 返回空、setCharTier 落 meta、
 *       wipeOutputs/deletePackage 连 cast 一起清（localStorage + RP_STORE 双清）。 */
const fs = require("fs");
const vm = require("vm");
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

function mkWorld() {
  const ls = new Map(), idb = new Map();
  const localStorage = {
    getItem: (k) => (ls.has(k) ? ls.get(k) : null),
    setItem: (k, v) => ls.set(k, String(v)),
    removeItem: (k) => ls.delete(k),
    key: (i) => Array.from(ls.keys())[i] || null,
    get length() { return ls.size; },
  };
  const RP_STORE = {
    getSync: (k) => (idb.has(k) ? idb.get(k) : (ls.has(k) ? ls.get(k) : null)),
    cacheSet: () => {},
    syncBig: (k, v) => idb.set(k, String(v)),
    removeItemAsync: (k) => { idb.delete(k); ls.delete(k); },
    hasIdbMark: (k) => idb.has(k),
  };
  const ctx = { console, JSON, Object, Array, String, Number, Math, Date, localStorage, RP_STORE };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync("www/rp/distill_package.js", "utf8"), ctx);
  return { P: ctx.DISTILL_PACKAGE, ls, idb };
}

const { P, ls, idb } = mkWorld();
const pkg = P.createPackage("测试书");
pkg.characters = [{ name: "甲", aliases: [] }, { name: "乙", aliases: [] }];
P.updatePackage(pkg);

/* ---- 老包：没有 cast 分区 ---- */
const empty = P.getCast(pkg.id);
t("老包 getCast 返回空表", empty && Array.isArray(empty.members) && empty.members.length === 0);
t("老包 getCast 带版本号", empty.v === 1);
t("不存在的包 getCast 也返回空表", P.getCast("pkg_nope").members.length === 0);

/* ---- 增 cast ---- */
const cast = { v: 1, members: [
  { name: "配角", aliases: ["小配"], tier: "supporting", brief: "账房先生", voice: "慢条斯理", traits: "精明", lines: ["账目没错。"], evidence: "ok" },
] };
P.saveData(pkg.id, "cast", cast);
const got = P.getCast(pkg.id);
t("getCast 读回成员", got.members.length === 1 && got.members[0].name === "配角");
t("getCast 保留 brief/voice", got.members[0].brief === "账房先生" && got.members[0].voice === "慢条斯理");
const castKey = "nd_package_" + pkg.id + "_cast";
t("cast 同步写入 RP_STORE 层", idb.has(castKey));
t("cast 同步写入 localStorage", ls.has(castKey));

/* ---- setCharTier ---- */
t("setCharTier 改乙为 supporting", P.setCharTier(pkg.id, "乙", "supporting") === true);
t("tier 落盘可读回", P.getPackage(pkg.id).characters[1].tier === "supporting");
t("setCharTier 改甲为 lead", P.setCharTier(pkg.id, "甲", "lead") === true &&
  P.getPackage(pkg.id).characters[0].tier === "lead");
t("非法 tier 拒绝", P.setCharTier(pkg.id, "甲", "boss") === false);
t("不存在的人拒绝", P.setCharTier(pkg.id, "丙", "lead") === false);
t("不存在的包拒绝", P.setCharTier("pkg_nope", "甲", "lead") === false);

/* ---- wipeOutputs：清产物保名单，cast 一并清 ---- */
P.wipeOutputs(pkg.id);
t("wipeOutputs 清 localStorage cast", !ls.has(castKey));
t("wipeOutputs 清 RP_STORE cast", !idb.has(castKey));
t("wipeOutputs 后 getCast 为空", P.getCast(pkg.id).members.length === 0);
t("wipeOutputs 保留 meta 与名单", !!P.getPackage(pkg.id) && P.getPackage(pkg.id).characters.length === 2);

/* ---- deletePackage：cast 键彻底清除（含 RP_STORE 层） ---- */
P.saveData(pkg.id, "cast", cast);
t("删前 cast 双写在位", ls.has(castKey) && idb.has(castKey));
P.deletePackage(pkg.id);
t("删包后 localStorage cast 消失", !ls.has(castKey));
t("删包后 RP_STORE cast 消失", !idb.has(castKey));
t("删包后 getCast 为空", P.getCast(pkg.id).members.length === 0);
t("删包后包本体消失", P.getPackage(pkg.id) === null);

/* ---- 静态：cast 已登记进 DATA_KEYS ---- */
const src = fs.readFileSync("www/rp/distill_package.js", "utf8");
t("DATA_KEYS 含 cast", /var DATA_KEYS = \[[^\]]*"cast"/.test(src));
t("导出 getCast/setCharTier", /getCast: getCast/.test(src) && /setCharTier: setCharTier/.test(src));

console.log(`cast_store: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
