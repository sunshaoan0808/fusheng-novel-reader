/* quickcfg 模块打磨回归（2026-12-16, polish/quickcfg-polish）：
 *   红断言(旧代码应失败):
 *     R1 saveCfg 返回 false/抛错时静默吞写失败——无任何字段级提示(app_quickcfg.js:108-109)
 *     R2 uiConfirm 挂起期间连点保存——双 saveCfg/双 toast/双跳转(:102-104 无重入锁)
 *     R3 quickCfgClose 后 __qcfgState 残留(:76-81)
 *     R4 nd_resume_chat 坏 JSON 永不清理——设置页保存后永远回不了对话(:146-147)
 *     R5 更多设置写恢复记录失败被静默吞——用户失去回原对话的路径且毫不知情
 *     N1 quickCfgOpen 重开面板不作废在途 discover——旧响应写进新面板的模型列表
 *     N2 nd_resume_chat 可解析但缺字段的坏记录永不清理——陈旧记录卡在恢复链路上
 *   护栏(修复不得回归): 正常保存链路、校验红字、toSettings 写恢复、afterSave 回填、
 *     normalize、T-3 改址不留旧 Key、close 后在途 discover 不写 DOM、拒绝后重入锁复位。
 * 假 DOM / 假存储，零联网。 */
const fs = require("fs"), vm = require("vm"), path = require("path");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const read = f => fs.readFileSync(path.join(WWW, f), "utf8");
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

function mkStore(init){
  const m = Object.assign({}, init || {});
  return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; }, _raw: m };
}
function mkEl(id){
  return { id: id || "", innerHTML: "", textContent: "", value: "", style: {}, dataset: {},
    className: "", children: [], parentNode: null,
    appendChild(c){ this.children.push(c); c.parentNode = this; return c; },
    addEventListener(){}, setAttribute(){}, focus(){ this.__focus = (this.__focus || 0) + 1; } };
}

function fresh(o){
  o = o || {};
  const store = o.store || mkStore();
  const els = {};
  const document = {
    body: mkEl("body"),
    getElementById: id => els[id] || null,
    createElement: tag => mkEl(""),
  };
  document.body.appendChild = function(el){ if(el && el.id) els[el.id] = el; el.parentNode = document.body; return el; };
  const ctx = {
    console, JSON, Math, Date, Promise, URL, String, Object, Array, Error, RegExp, parseInt,
    localStorage: store, document,
    setTimeout: (fn, ms) => setTimeout(fn, 0), clearTimeout: id => clearTimeout(id),
    esc: s => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;"),
    CHAT: { mode: "single", runId: "honglou_full", name: "林黛玉" },
    __cfg: JSON.parse(JSON.stringify(o.cfg || {})),
    __saved: [], __toasts: [], __chat: null, __navCalls: [], __confirms: 0,
    getCfg: () => JSON.parse(JSON.stringify(ctx.__cfg)),
    saveCfg: c => { ctx.__saved.push(c); if(o.saveCfgThrows) throw new Error("boom"); if(o.saveCfgRet === false) return false;
      ctx.__cfg = JSON.parse(JSON.stringify(c)); return true; },
    rpToast: m => { ctx.__toasts.push(String(m)); },
    chatWith: (r, n) => { ctx.__chat = r + "|" + n; },
    setNav: (n, f) => { ctx.__navCalls.push([n, f]); },
    mountModal: el => { el.__on = true; },
    unmountModal: el => { el.__on = false; el.__closed = (el.__closed || 0) + 1; },
  };
  ctx.uiConfirm = async () => { ctx.__confirms++; return (o.confirmRet === undefined ? true : o.confirmRet); };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(read("js/app_quickcfg.js"), ctx, { filename: "js/app_quickcfg.js" });
  if(o.keybind) vm.runInContext(read("rp/keybind.js"), ctx, { filename: "rp/keybind.js" });
  ctx.store = store; ctx.els = els;
  ctx.eval = code => vm.runInContext(code, ctx);
  return ctx;
}
/* 面板字段注入假 DOM（innerHTML 字符串不会被假 DOM 解析） */
function seed(c, vals){
  for(const k of ["qc_base", "qc_model", "qc_key", "qc_base_err", "qc_model_err", "qc_key_err", "qc_models", "chat_in"])
    if(!c.els[k]) c.els[k] = mkEl(k);
  if(vals){ for(const k in vals) c.els[k].value = vals[k]; }
  return c;
}
const resetErrs = c => ["qc_base_err", "qc_model_err", "qc_key_err"].forEach(id => { c.els[id].textContent = ""; });

(async () => {

/* ---------- R1 吞写失败:saveCfg false / 抛错都要有字段级提示 ---------- */
{
  const c = fresh({ cfg: {}, saveCfgRet: false });
  c.eval("quickCfgOpen({from:'chat',draft:'d',runId:'r1',name:'n'})");
  seed(c, { qc_base: "https://a.com/v1", qc_model: "m", qc_key: "sk-1" });
  const r = await c.eval("quickCfgSave()");
  t("R1a saveCfg 返回 false 时 quickCfgSave 返回 false", r === false);
  t("R1b 写失败给字段级中文提示(不再静默)", c.els.qc_key_err.textContent.length > 0 && /保存|存储|失败/.test(c.els.qc_key_err.textContent));
  t("R1c 写失败不关面板", c.els.qcfg && c.els.qcfg.__on === true);

  const c2 = fresh({ cfg: {}, saveCfgThrows: true });
  c2.eval("quickCfgOpen({from:'chat'})");
  seed(c2, { qc_base: "https://a.com/v1", qc_model: "m", qc_key: "sk-1" });
  const r2 = await c2.eval("quickCfgSave()");
  t("R1d saveCfg 抛错同样返回 false 且有提示", r2 === false && c2.els.qc_key_err.textContent.length > 0);
}

/* ---------- R2 重入竞态:确认框挂起期间连点保存只许一次 ---------- */
{
  const c = fresh({ cfg: {} });
  let resolveConfirm; const gate = new Promise(res => { resolveConfirm = res; });
  c.uiConfirm = () => { c.__confirms++; return gate; }; // 可控挂起
  c.eval("quickCfgOpen({from:'chat',draft:'d',runId:'r1',name:'n'})");
  seed(c, { qc_base: "http://a.com/v1", qc_model: "m", qc_key: "sk-1" });
  const p1 = c.eval("quickCfgSave()");
  const p2 = c.eval("quickCfgSave()"); // 第一个 await 挂起期间第二次点击
  resolveConfirm(true);
  const [r1, r2] = await Promise.all([p1, p2]);
  t("R2a 连点两次只落盘一次", c.__saved.length === 1);
  t("R2b 连点两次只确认一次", c.__confirms === 1);
  t("R2c 第二次点击返回 false", r1 === true && r2 === false);
  t("R2d 连点两次只关一次面板", c.els.qcfg.__closed === 1);
  t("R2e 连点两次只提示一次", c.__toasts.filter(s => s.indexOf("配好") >= 0).length === 1);

  // 拒绝确认后重入锁必须复位,否则用户再也存不了
  const c3 = fresh({ cfg: {}, confirmRet: false });
  seed(c3); // 先建元素
  c3.eval("quickCfgOpen({from:'chat'})");
  seed(c3, { qc_base: "http://a.com/v1", qc_model: "m", qc_key: "sk-1" });
  t("R2f 拒绝确认返回 false", await c3.eval("quickCfgSave()") === false);
  c3.uiConfirm = async () => true;
  t("R2g 拒绝后重试仍能保存(锁已复位)", await c3.eval("quickCfgSave()") === true && c3.__saved.length === 1);
}

/* ---------- R3 quickCfgClose 后状态残留 ---------- */
{
  const c = fresh({ cfg: {} });
  c.eval("quickCfgOpen({from:'chat',draft:'d',runId:'r1',name:'n'})");
  t("R3a open 后状态在场", !!c.eval("__qcfgState"));
  c.eval("quickCfgClose()");
  t("R3b close 后状态清空(不留 stale 面板态)", c.eval("__qcfgState") === null);
}

/* ---------- R4 nd_resume_chat 坏 JSON 永不清理 ---------- */
{
  const c = fresh({ cfg: { base: "https://x/v1", key: "k", model: "m" },
    store: mkStore({ nd_resume_chat: "{坏JSON" }) });
  const r = c.eval("quickCfgAfterSave()");
  t("R4a 坏记录不接管跳转", r === false);
  t("R4b 坏记录被清理(不会每次保存都撞上)", c.store.getItem("nd_resume_chat") === null);
}

/* ---------- R5 更多设置:恢复记录写入失败不再静默 ---------- */
{
  const c = fresh({ cfg: {} });
  c.eval("quickCfgOpen({from:'chat',draft:'半截话',runId:'r5',name:'武松'})");
  /* 配额满:setItem 抛错(真机 localStorage 写满是明确异常路径) */
  const realSet = c.localStorage.setItem;
  c.localStorage.setItem = function(k, v){ if(k === "nd_resume_chat") throw new Error("QuotaExceeded"); return realSet.call(c.localStorage, k, v); };
  c.eval("quickCfgToSettings()");
  t("R5a 恢复记录写失败有用户可见提示(不再只剩 console)",
    c.__toasts.some(s => /回不到|无法回到|记录|存/.test(s)));
  t("R5b 写失败仍完成跳转(不吞导航)", c.__navCalls.length === 1 && c.__navCalls[0][0] === "settings");
}

/* ---------- N1 重开面板:在途 discover 不得写新面板 ---------- */
{
  const c = fresh({ cfg: {} });
  c.eval("quickCfgOpen({from:'chat',runId:'x',name:'y'})");
  seed(c, { qc_base: "https://old.com/v1", qc_key: "sk-old" });
  let resolveFetch;
  c.fetch = () => new Promise(res => { resolveFetch = res; });
  c.eval("quickCfgDiscover()"); /* 在途:fetch 未回 */
  c.eval("quickCfgOpen({from:'chat',runId:'x',name:'y'})"); /* 未 close 直接重开(多处入口可再调) */
  resolveFetch({ ok: true, json: async () => ({ data: [{ id: "m-stale" }] }) });
  await new Promise(res => setTimeout(res, 0));
  await new Promise(res => setTimeout(res, 0));
  t("N1a 重开后面板不被旧 discover 灌入过期模型列表", c.els.qc_models.children.length === 0);
  t("N1b 重开后模型输入框不被旧 discover 回填", c.els.qc_model.value !== "m-stale");
}

/* ---------- N2 可解析但缺字段的坏记录也要清理 ---------- */
{
  for(const [label, raw] of [["数组", "[]"], ["字符串", '"abc"'], ["null", "null"], ["空对象", "{}"]]){
    const c = fresh({ store: mkStore({ nd_resume_chat: raw }) });
    const r = c.eval("quickCfgAfterSave()");
    t(`N2(${label}) 缺字段记录不接管跳转`, r === false);
    t(`N2(${label}) 坏记录被清理(不再永卡在恢复链路)`, c.store.getItem("nd_resume_chat") === null);
  }
  /* 护栏:无记录时不写不删不误跳 */
  const c = fresh({});
  t("N2g 无记录返回 false 不跳转", c.eval("quickCfgAfterSave()") === false && c.__chat === null);
}

/* ---------- 护栏:既有行为不得回归 ---------- */
{
  const c = fresh({ cfg: {} });
  c.els["chat_in"] = mkEl("chat_in"); c.els["chat_in"].value = "你好，黛玉";
  c.eval("quickCfgOpen({from:'chat'})");
  seed(c, { qc_base: "https://api.example.com/v1/", qc_model: "gpt-4o-mini", qc_key: "sk-new" });
  c.store.setItem("nd_resume_chat", "stale");
  const ok = await c.eval("quickCfgSave()");
  t("G1 正常保存返回 true 并落盘 base/model/key/keyBase",
    ok === true && c.__cfg.base === "https://api.example.com/v1" && c.__cfg.model === "gpt-4o-mini" &&
    c.__cfg.key === "sk-new" && c.__cfg.keyBase === "https://api.example.com/v1");
  t("G2 对话页保存后清恢复键、关面板、回草稿、提示、状态清",
    c.store.getItem("nd_resume_chat") === null && c.els.qcfg.__on === false &&
    c.els["chat_in"].value === "你好，黛玉" && c.__toasts.some(s => s.indexOf("配好") >= 0) &&
    c.eval("__qcfgState") === null);

  const cv = fresh({ cfg: {} });
  cv.eval("quickCfgOpen({from:'chat'})");
  seed(cv, { qc_base: "", qc_model: "", qc_key: "" });
  const rv = await cv.eval("quickCfgSave()");
  t("G3 空表单三处红字且不落盘", rv === false && cv.__saved.length === 0 &&
    cv.els.qc_base_err.textContent.indexOf("接口地址") >= 0 &&
    cv.els.qc_model_err.textContent.indexOf("模型") >= 0 &&
    cv.els.qc_key_err.textContent.indexOf("Key") >= 0);
}
{
  const c = fresh({ cfg: {} });
  c.eval("quickCfgOpen({from:'chat',draft:'打完一半的话',runId:'r9',name:'武松'})");
  c.eval("quickCfgToSettings()");
  const rec = JSON.parse(c.store.getItem("nd_resume_chat") || "null");
  t("G4 更多设置先写恢复记录再跳设置页",
    rec && rec.runId === "r9" && rec.name === "武松" && rec.draft === "打完一半的话" &&
    c.__navCalls.length === 1 && c.__navCalls[0][0] === "settings");
}
{
  const c = fresh({ cfg: { base: "https://x/v1", key: "sk-old", model: "m" } });
  c.els["chat_in"] = mkEl("chat_in");
  c.store.setItem("nd_resume_chat", JSON.stringify({ runId: "honglou_full", name: "林黛玉", draft: "回来的草稿" }));
  const r = c.eval("quickCfgAfterSave()");
  t("G5 好记录接管跳转并回填草稿",
    r === true && c.__chat === "honglou_full|林黛玉" &&
    c.store.getItem("nd_resume_chat") === null && c.els["chat_in"].value === "回来的草稿");
}
{
  const c = fresh({});
  t("G6 normalize 补 /v1 与去尾斜杠",
    c.eval('quickCfgNormalize("https://foo.com")') === "https://foo.com/v1" &&
    c.eval('quickCfgNormalize("https://foo.com/v1/")') === "https://foo.com/v1");
}
{
  /* T-3 口径:改地址且未重填 Key → 旧 Key 不复用,保存被红字拦下 */
  const c = fresh({ cfg: { base: "https://a.com/v1", key: "sk-a", keyBase: "https://a.com/v1", model: "m" }, keybind: true });
  c.eval("quickCfgOpen({from:'chat'})");
  seed(c, { qc_base: "https://evil.example/v1", qc_model: "m", qc_key: "" });
  const r = await c.eval("quickCfgSave()");
  t("G7 改地址留空 Key 被拦且红字指向 Key",
    r === false && c.__saved.length === 0 && c.els.qc_key_err.textContent.indexOf("Key") >= 0);
}
{
  /* close 后在途 discover 不得再写 DOM(probe 守卫,既有行为护栏) */
  const c = fresh({ cfg: {} });
  c.eval("quickCfgOpen({from:'chat'})");
  seed(c, { qc_base: "https://a.com/v1", qc_key: "sk-1" });
  let resolveFetch;
  c.fetch = () => new Promise(res => { resolveFetch = res; });
  const p = c.eval("quickCfgDiscover()");
  c.eval("quickCfgClose()");
  resolveFetch({ ok: true, json: async () => ({ data: [{ id: "m1" }, { id: "m2" }] }) });
  await p;
  t("G8 close 后迟到的 discover 应答不写下拉框", c.els.qc_models.children.length === 0);

  const c2 = fresh({ cfg: {} });
  c2.eval("quickCfgOpen({from:'chat'})");
  seed(c2, { qc_base: "https://a.com/v1", qc_key: "sk-1" });
  c2.fetch = async () => ({ ok: true, json: async () => ({ data: [{ id: "m1" }, { id: "bad" }, null] }) });
  await c2.eval("quickCfgDiscover()");
  t("G9 成功应答填充模型下拉并预选第一个",
    c2.els.qc_models.children.length === 2 && c2.els.qc_model.value === "m1" &&
    c2.els.qc_key_err.textContent.indexOf("已获取") >= 0);
}

console.log(`quickcfg: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
})().catch(e => { console.log("FATAL:", e && e.stack || e); process.exit(1); });
