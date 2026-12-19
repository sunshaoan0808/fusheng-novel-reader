/* fspk_store.js focused regression tests. */
"use strict";
const S = require("../www/js/fspk_store.js");

let pass = 0, fail = 0;
function t(name, condition, extra) {
  if (condition) pass++;
  else { fail++; console.log("FAIL:", name, extra === undefined ? "" : extra); }
}

(async () => {
  const oldLS = global.localStorage;
  const map = Object.create(null);
  global.localStorage = {
    getItem(k) { return Object.prototype.hasOwnProperty.call(map, k) ? map[k] : null; },
    setItem() { throw new Error("QuotaExceededError"); },
    removeItem(k) { delete map[k]; },
    key() { return null; },
    get length() { return 0; }
  };
  S.setBackend(S.browserBackend());
  let rejected = false;
  try { await S.writeIndex([{ id: "quota.book" }]); }
  catch (e) { rejected = true; }
  t("localStorage 配额失败应拒绝写索引", rejected);

  t("坏 base64 blob 应安全判为无效", S.parseBlob(JSON.stringify({
    format: S.STORE_FORMAT, manifest: {}, files: { "data.txt": "%%%not-base64%%%" }
  })) === null);
  t("非对象 files 应安全判为无效", S.parseBlob(JSON.stringify({
    format: S.STORE_FORMAT, manifest: {}, files: []
  })) === null);

  const hiddenBase = S.memoryBackend();
  const hiddenBackend = {
    get: hiddenBase.get, set: hiddenBase.set, remove: hiddenBase.remove,
    getSync: hiddenBase.getSync, keys: () => Promise.resolve([])
  };
  S.setBackend(hiddenBackend);
  const snap = await S.snapshotState(["hidden.book"]);
  await hiddenBackend.set(S.packKey("hidden.book"), "new final blob");
  await S.restoreState(snap);
  t("不可枚举后端回滚应删除本次新增 final blob", await hiddenBackend.get(S.packKey("hidden.book")) === null);

  global.localStorage = oldLS;
  S.setBackend(null);
  console.log(`\n${pass} passed / ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
