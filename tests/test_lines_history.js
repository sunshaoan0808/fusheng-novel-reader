/* RP_LINES 事件线历史版本与回退单测（纯 Node，自建 localStorage mock，与 test_lines.js 同风格）。 */
const fs = require("fs"), path = require("path");
const rootDir = path.resolve(__dirname, "..");
const WWW = fs.existsSync(path.join(rootDir, "assets/www")) ? path.join(rootDir, "assets/www") : path.join(rootDir, "www");
const store = {};
globalThis.localStorage = {
  getItem: k => Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null,
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; },
  clear: () => { Object.keys(store).forEach(k => delete store[k]); }
};
const L = require(path.join(WWW, "rp", "lines.js"));
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

const ledgerOf = (name, extra) => Object.assign({
  version: 1,
  updatedAt: "2024-01-01T00:00:00.000Z",
  items: [{
    id: "E1", name: name, stage: "起线", desc: "desc-" + name, next: "next-" + name,
    when: "", agency: "player", stall: false, restore: "", pin: false, adult: false,
    ticketId: "", sourceLineId: "", createdAt: "2024-01-01", updatedAt: "2024-01-01"
  }]
}, extra || {});

/* ── 导出与历史 key ── */
{
  t("历史函数已导出",
    ["historyKey", "pushHistory", "listHistory", "restoreHistory", "clearHistory"]
      .every(k => typeof L[k] === "function"));
  const scope = L.scopeKey("runH", "历史");
  t("历史 key 独立于当前账本键",
    L.historyKey(scope) === "nd_rp_lines_history_v1::" + scope &&
    L.historyKey(scope) !== scope &&
    L.HISTORY_PREFIX === "nd_rp_lines_history_v1::" &&
    L.MAX_HISTORY === 10);
}

/* ── 空历史 ── */
{
  const scope = L.scopeKey("runEmpty", "空");
  t("空历史 listHistory 返回空数组", (() => {
    const h = L.listHistory(scope);
    return Array.isArray(h) && h.length === 0;
  })());
  t("无历史 restore 任意索引返回 null", L.restoreHistory(scope, 0) === null && L.restoreHistory(scope, 3) === null);
  t("空历史 clearHistory 安全", (() => {
    let threw = false;
    try{ L.clearHistory(scope); }catch(e){ threw = true; }
    return !threw && L.listHistory(scope).length === 0;
  })());
}

/* ── push 顺序 / label / 深拷贝 / 空账本 / 不污染当前键 ── */
{
  const scope = L.scopeKey("runOrder", "顺序");
  t("空账本 pushHistory 可记录且不崩溃", (() => {
    t("pushHistory 首次返回 true", L.pushHistory(scope, "空账本") === true);
    const h = L.listHistory(scope);
    return h.length === 1 && h[0].label === "空账本" &&
      h[0].ledger && Array.isArray(h[0].ledger.items) && h[0].ledger.items.length === 0 &&
      typeof h[0].at === "string" && h[0].at.length > 0;
  })());
  t("push 空账本后当前账本键仍为空", L.load(scope).items.length === 0);

  const led1 = ledgerOf("甲线", {updatedAt: "2024-01-02T00:00:00.000Z"});
  L.save(scope, led1);
  t("push 第二次成功", L.pushHistory(scope, "版本一") === true);
  const led2 = ledgerOf("乙线", {updatedAt: "2024-01-03T00:00:00.000Z"});
  L.save(scope, led2);
  t("push 第三次成功", L.pushHistory(scope, "版本二") === true);

  const h = L.listHistory(scope);
  t("listHistory 最新在前且 label 正确",
    h.length === 3 &&
    h[0].label === "版本二" && h[1].label === "版本一" && h[2].label === "空账本");
  t("历史账本快照内容正确",
    h[0].ledger.items.length === 1 && h[0].ledger.items[0].name === "乙线" &&
    h[1].ledger.items.length === 1 && h[1].ledger.items[0].name === "甲线" &&
    h[2].ledger.items.length === 0);
  t("pushHistory 不改垮当前账本键",
    L.load(scope).items.length === 1 && L.load(scope).items[0].name === "乙线");

  /* 修改当前账本与 listHistory 返回值都不应影响已存历史快照 */
  const hNow = L.listHistory(scope);
  hNow[0].ledger.items[0].name = "外部乱改";
  L.save(scope, ledgerOf("丙线"));
  t("历史快照与当前账本/返回值隔离",
    L.listHistory(scope)[0].ledger.items[0].name === "乙线" &&
    L.listHistory(scope)[0].label === "版本二");
}

/* ── 超过 10 条截断（保留最新 10 条，最新在前） ── */
{
  const scope = L.scopeKey("runMax", "截断");
  for(let i = 1; i <= 12; i++){
    L.save(scope, ledgerOf("线" + i));
    L.pushHistory(scope, "L" + i);
  }
  const h = L.listHistory(scope);
  t("超过 10 条只保留 10 条", h.length === 10);
  t("截断保留最新 10 条且最新在前",
    h[0].label === "L12" && h[0].ledger.items[0].name === "线12" &&
    h[9].label === "L3" && h[9].ledger.items[0].name === "线3" &&
    !h.some(x => x.label === "L1" || x.label === "L2"));
}

/* ── restoreHistory 恢复与非法索引保护 ── */
{
  const scope = L.scopeKey("runRestore", "回退");
  L.save(scope, ledgerOf("第一版"));
  L.pushHistory(scope, "v1");
  L.save(scope, ledgerOf("第二版"));
  L.pushHistory(scope, "v2");
  L.save(scope, ledgerOf("当前版"));

  const restored = L.restoreHistory(scope, 1);
  t("restoreHistory 按索引恢复并返回 ledger",
    restored && restored.version === 1 && restored.items.length === 1 &&
    restored.items[0].name === "第一版");
  t("restore 后当前 scope 账本为恢复版本",
    L.load(scope).items.length === 1 && L.load(scope).items[0].name === "第一版");
  t("restore 返回独立副本，改它不影响当前存储", (() => {
    restored.items[0].name = "改返回值";
    return L.load(scope).items[0].name === "第一版";
  })());
  t("restore 历史列表本身不被改写",
    L.listHistory(scope).length === 2 &&
    L.listHistory(scope)[0].label === "v2" && L.listHistory(scope)[1].label === "v1");

  const beforeBad = JSON.stringify(L.load(scope));
  t("非法索引返回 null", [
    L.restoreHistory(scope, -1),
    L.restoreHistory(scope, 2),
    L.restoreHistory(scope, 99),
    L.restoreHistory(scope, 1.5),
    L.restoreHistory(scope, NaN),
    L.restoreHistory(scope, "0"),
    L.restoreHistory(scope, null),
    L.restoreHistory(scope, undefined)
  ].every(x => x === null));
  t("非法索引不破坏当前数据", JSON.stringify(L.load(scope)) === beforeBad);

  t("restoreHistory 非法索引在空 scope 返回 null", L.restoreHistory(L.scopeKey("runNo", "无"), 0) === null);
}

/* ── 坏 JSON / 非数组 / 缺 localStorage 容错 ── */
{
  const scope = L.scopeKey("runBad", "损坏");
  const cur = ledgerOf("当前保留");
  L.save(scope, cur);
  const hKey = L.historyKey(scope);

  localStorage.setItem(hKey, "{bad json");
  t("历史坏 JSON listHistory 返回空数组", (() => {
    let threw = false, h;
    try{ h = L.listHistory(scope); }catch(e){ threw = true; }
    return !threw && Array.isArray(h) && h.length === 0;
  })());
  t("历史坏 JSON restoreHistory 返回 null 且不破坏当前数据",
    L.restoreHistory(scope, 0) === null &&
    L.load(scope).items.length === 1 && L.load(scope).items[0].name === "当前保留");
  t("历史坏 JSON 上 pushHistory 可恢复写入",
    L.pushHistory(scope, "坏后第一版") === true &&
    L.listHistory(scope).length === 1 &&
    L.listHistory(scope)[0].label === "坏后第一版");

  localStorage.setItem(hKey, "{}");
  t("历史非数组对象 listHistory 返回空数组",
    Array.isArray(L.listHistory(scope)) && L.listHistory(scope).length === 0);
  t("历史非数组对象 restoreHistory 返回 null",
    L.restoreHistory(scope, 0) === null && L.load(scope).items[0].name === "当前保留");

  localStorage.setItem(hKey, "123");
  t("历史非数组数字 listHistory 返回空数组", L.listHistory(scope).length === 0);
  localStorage.setItem(hKey, "null");
  t("历史 JSON null listHistory 返回空数组", L.listHistory(scope).length === 0);

  L.pushHistory(scope, "待清空");
  t("clearHistory 清空历史且不影响当前账本", (() => {
    L.clearHistory(scope);
    return L.listHistory(scope).length === 0 &&
      localStorage.getItem(hKey) === null &&
      L.load(scope).items.length === 1 && L.load(scope).items[0].name === "当前保留";
  })());
}

/* ── localStorage 缺失容错 ── */
{
  const savedLS = globalThis.localStorage;
  const scope = L.scopeKey("runNoLS", "无存储");
  let results;
  let threw = false;
  try{
    globalThis.localStorage = null;
    results = {
      list: L.listHistory(scope),
      restore: L.restoreHistory(scope, 0),
      push: L.pushHistory(scope, "x"),
      clear: L.clearHistory(scope)
    };
  }catch(e){ threw = true; }
  globalThis.localStorage = savedLS;
  t("localStorage 缺失四函数不抛且返回安全值",
    !threw && Array.isArray(results.list) && results.list.length === 0 &&
    results.restore === null && results.push === false && results.clear === false);
  t("恢复 localStorage 后历史功能正常", (() => {
    L.save(scope, ledgerOf("恢复存储"));
    return L.pushHistory(scope, "ok") === true &&
      L.listHistory(scope).length === 1 &&
      L.restoreHistory(scope, 0).items[0].name === "恢复存储";
  })());
}

/* ── 历史与既有当前账本函数行为不变 ── */
{
  const scope = L.scopeKey("runCompat", "兼容");
  const led = ledgerOf("兼容线");
  L.save(scope, led);
  t("save/load/clear 原有行为不变",
    L.load(scope).items[0].name === "兼容线" &&
    L.load(scope).version === 1 && typeof L.load(scope).updatedAt === "string");
  L.pushHistory(scope, "兼容快照");
  const parsed = L.parseLineWidget("<line_widget>\nLine: 旧线|起线|x|player|false|false\nDesc: d\nNext: n\n</line_widget>");
  t("parseLineWidget 返回结构不变",
    parsed.items.length === 1 && Array.isArray(parsed.rejected) &&
    parsed.items[0].name === "旧线" && parsed.items[0].pin === false);
  L.clear(scope);
  t("clear 当前账本不影响历史", L.load(scope).items.length === 0 && L.listHistory(scope).length === 1);
  L.clearHistory(scope);
  t("清理历史不影响其它 scope", (() => {
    const scope2 = L.scopeKey("runCompat", "其它");
    L.pushHistory(scope2, "别家");
    L.clearHistory(scope);
    return L.listHistory(scope).length === 0 && L.listHistory(scope2).length === 1;
  })());
}

/* ── 静态约束（不引入网络/DOM/定时器） ── */
{
  const src = fs.readFileSync(path.join(WWW, "rp", "lines.js"), "utf8");
  const tokens = [["fe", "tch"].join(""), ["doc", "ument"].join(""), ["set", "Timeout"].join(""), ["set", "Interval"].join("")];
  t("历史实现无网络/DOM/定时器", tokens.every(w => !new RegExp("\\b" + w + "\\b").test(src)));
}

console.log(`lines_history: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
