/* 生图默认种子回归 (2026-12-14): 有种子首次启动注册+指派+标记;
 * 重启不重复; 用户删掉后不复活; 已有指派不覆盖; 无种子不做事不写标记。 */
const fs = require("fs");
const vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

function makeCtx(mem, seed) {
  const localStorage = {
    getItem: k => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: k => mem.delete(k),
    key: i => Array.from(mem.keys())[i] || null,
    get length() { return mem.size; },
    clear: () => mem.clear()
  };
  const sb = { localStorage, console, Date, Math, JSON, RegExp, Object, Array, String, Number,
    parseInt, parseFloat, setTimeout, clearTimeout, Promise, Map, Set };
  sb.window = sb; sb.globalThis = sb;
  if (seed !== undefined) sb.__IMG_SEED__ = seed;
  const ctx = vm.createContext(sb);
  vm.runInContext(fs.readFileSync(WWW + "/rp/llm_roles.js", "utf8"), ctx, { filename: "llm_roles.js" });
  return sb;
}
const SEED = { name: "生图默认", base: "https://img.example/v1", key: "SEEDKEY", model: "image" };

{ /* 有种子: 注册 + 指派 + 标记 */
  const mem = new Map();
  const sb = makeCtx(mem, SEED);
  const R = sb.LLM_ROLES;
  const r = R.resolve("image");
  t("种子注册并指派 image", !!r && r.base === SEED.base && r.key === SEED.key && r.model === "image");
  t("一次性标记已写", mem.get("nd_img_seed_v1") === "1");
  const n = R.getProviders().length;
  const sb2 = makeCtx(mem, SEED); /* 重启 */
  t("重启不重复注册", sb2.LLM_ROLES.getProviders().length === n);
  const pid = sb2.LLM_ROLES.getRoles().image.pid;
  sb2.LLM_ROLES.removeProvider(pid); /* 用户删掉 */
  const sb3 = makeCtx(mem, SEED);
  t("删掉后不复活", sb3.LLM_ROLES.resolve("image") === null);
}
{ /* 已有指派不覆盖 */
  const mem = new Map();
  const sb = makeCtx(mem, null);
  const pid = sb.LLM_ROLES.addProvider({ name: "我的生图", base: "https://mine/v1", key: "MK", models: ["flux"] });
  sb.LLM_ROLES.setRole("image", pid, "flux");
  const sb2 = makeCtx(mem, SEED);
  const r = sb2.LLM_ROLES.resolve("image");
  t("已有指派不被种子覆盖", !!r && r.base === "https://mine/v1" && r.model === "flux");
  t("覆盖场景仍写标记", mem.get("nd_img_seed_v1") === "1");
}
{ /* 无种子: 不做事不写标记 */
  const mem = new Map();
  const sb = makeCtx(mem, null);
  t("无种子不指派", sb.LLM_ROLES.resolve("image") === null);
  t("无种子不写标记", !mem.has("nd_img_seed_v1"));
}
console.log(`test_img_seed: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
