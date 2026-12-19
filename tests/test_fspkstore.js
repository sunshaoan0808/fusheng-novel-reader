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
  global.localStorage = oldLS;
  S.setBackend(null);
  console.log(`\n${pass} passed / ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
