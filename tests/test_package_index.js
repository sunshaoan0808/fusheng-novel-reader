/* 剧本包索引防空读 (2026-11-28 真机实报: 删一个包后列表全空, 切换才回来):
 * 存储层瞬时返回空索引时, listPackages 必须以同步写入的 localStorage 为准。 */
const fs = require("fs"), vm = require("vm"), path = require("path");
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : (fail++, console.log("  FAIL", m)); };

function load(storeGetResult) {
  const lsData = {
    nd_package_index: JSON.stringify([
      { id: "pkg_a", novel: "甲书", created: 1, charCount: 2 },
      { id: "pkg_b", novel: "乙书", created: 2, charCount: 1 }]),
  };
  const ctx = {
    console,
    localStorage: {
      getItem: (k) => (k in lsData ? lsData[k] : null),
      setItem: (k, v) => { lsData[k] = String(v); },
      removeItem: (k) => { delete lsData[k]; },
      key: (i) => Object.keys(lsData)[i] || null,
      get length() { return Object.keys(lsData).length; },
    },
    RP_STORE: {
      getSync: () => storeGetResult,
      cacheGet: () => storeGetResult,
      cacheSet: () => {},
      syncBig: () => {},
      removeItemAsync: () => Promise.resolve(),
    },
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "www/rp/distill_package.js"), "utf8"), ctx);
  return ctx.DISTILL_PACKAGE;
}

let P = load("[]");
ok(P.listPackages().length === 2, "存储层读空时回退 localStorage, 两个包都在");
P = load(null);
ok(P.listPackages().length === 2, "存储层读 null 时同样回退");
P = load(JSON.stringify([{ id: "pkg_a", novel: "甲书", created: 1, charCount: 2 }]));
ok(P.listPackages().length === 1 && P.listPackages()[0].novel === "甲书", "存储层有值时以存储层为准, 不被 localStorage 旧值干扰");

console.log(`test_package_index: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
