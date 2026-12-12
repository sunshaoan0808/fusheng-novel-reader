/* 首次十分钟改版回归（2026-12-12）：
 *   1) 选角直达对话：仪式完成 / 首页世界头像点击都直接进聊天，不再经过角色详情导航页；
 *   2) 价值墙原地配置：未配 API Key 时在对话页原地弹配置，保存后留在原对话且草稿不丢；
 *   3) 仪式终点改对话：worldObFinish 有角色时直接 chatWith，不落世界导航页。
 * 假 DOM / 假存储，零联网。 */
const fs = require("fs"), vm = require("vm"), path = require("path");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const read = f => fs.readFileSync(path.join(WWW, f), "utf8");
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

function mkStore(init){
  const m = Object.assign({}, init || {});
  return {
    getItem: k => (k in m ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; },
    clear: () => { for(const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null,
    get length(){ return Object.keys(m).length; },
    _raw: m
  };
}
function mkClassList(){
  let set = [];
  return {
    add(c){ if(set.indexOf(c) < 0) set.push(c); },
    remove(c){ set = set.filter(x => x !== c); },
    contains(c){ return set.indexOf(c) >= 0; },
    toggle(c, v){ if(v === undefined) v = !this.contains(c); v ? this.add(c) : this.remove(c); return v; },
    _set: () => set.slice()
  };
}
function mkEl(id){
  const el = { id: id || "", innerHTML: "", textContent: "", value: "", style: {}, dataset: {},
    className: "", classList: mkClassList(), children: [],
    appendChild(c){ this.children.push(c); return c; }, remove(){},
    addEventListener(){}, setAttribute(){}, getAttribute(){ return null; },
    querySelector(){ return null; }, querySelectorAll(){ return []; },
    scrollTo(){}, focus(){}, insertAdjacentHTML(){} };
  return el;
}
const INDEX = [
  { run_id: "honglou_full", novel: "红楼梦", characters: ["刘姥姥", "晴雯", "林黛玉", "贾宝玉"], has_plot: true, has_worldcard: true },
  { run_id: "shuihu_full", novel: "水浒传", characters: ["林冲", "武松"], has_plot: true, has_worldcard: true }
];
const ESC = s => String(s == null ? "" : s)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const JQ = s => String(s == null ? "" : s)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/"/g, "&quot;");

function loadCtx(o){
  o = o || {};
  const store = o.store || mkStore();
  const els = {};
  const document = {
    body: mkEl("body"), head: mkEl("head"),
    getElementById: id => els[id] || null,
    createElement: () => mkEl(),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener(){}
  };
  document.body.appendChild = el => { if(el && el.id) els[el.id] = el; return el; };
  const ctx = {
    console, JSON, Math, Date, Promise, parseInt, parseFloat, String, Object, Array, RegExp, isFinite,
    localStorage: store, document,
    setTimeout: fn => { if(typeof fn === "function") fn(); return 0; }, clearTimeout(){},
    INDEX: o.INDEX || JSON.parse(JSON.stringify(INDEX)),
    BOOKCOVER: {}, NAV: "chat", RUN: null, TAB: "chars", __backAction: null,
    view: mkEl("view"), titleEl: mkEl("title"), subEl: mkEl("sub"), tabs: mkEl("tabs"),
    mainnav: { querySelectorAll: () => [] },
    esc: ESC, jq: JQ, icon: () => "<i></i>",
    CHAT: { mode: "single", runId: "honglou_full", name: "林黛玉" },
    __cfg: o.cfg || {}, __toasts: [], __sent: [], __chat: null, __detail: null, __navCalls: [],
    getCfg: () => ctx.__cfg,
    saveCfg: c => { ctx.__cfg = JSON.parse(JSON.stringify(c)); (ctx.__saved = ctx.__saved || []).push(c); return true; },
    uiConfirm: async () => true,
    rpToast: msg => { ctx.__toasts.push(String(msg)); },
    rpToastOnce: msg => { ctx.__toasts.push(String(msg)); },
    chatWith: (r, n) => { ctx.__chat = r + "|" + n; ctx.NAV = "chat"; },
    charDetail: (r, n) => { ctx.__detail = r + "|" + n; },
    setNav: (n, f) => { ctx.__navCalls.push([n, f]); ctx.NAV = n; },
    $: sel => { const id = String(sel).replace(/^#/, ""); return els[id] || (els[id] = mkEl(id)); },
    chatHistKey: () => "k", getHist: () => [],
    sendChatText: text => { ctx.__sent.push(text); },
    showWorldHome: undefined
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for(const f of ["rp/motion.js", "rp/escutil.js", "js/app_quickcfg.js", "js/app_world.js", "js/app_plotline.js"]){
    if(fs.existsSync(path.join(WWW, f))) vm.runInContext(read(f), ctx, { filename: f });
  }
  ctx.store = store;
  ctx.els = els;
  ctx.eval = code => { try{ return vm.runInContext(code, ctx); }catch(e){ return undefined; } };
  ctx.els.worldob = mkEl("worldob");
  ctx.els["chat_in"] = mkEl("chat_in");
  return ctx;
}

/* ---------- 1. 选角直达对话 ---------- */
{
  const c = loadCtx();
  c.eval("__worldOb={step:3,bookId:'honglou_full',charName:'林黛玉',worldName:'大观园'};worldObFinish()");
  t("仪式完成直接开聊所选角色", c.__chat === "honglou_full|林黛玉");
  t("仪式完成不落世界导航页", c.view.innerHTML.indexOf("wh-seg") < 0);
  t("仪式完成仍写世界记录与完成键",
    JSON.parse(c.store.getItem("nd_world_v1") || "{}").char === "林黛玉" && c.store.getItem("nd_onboarded_v2") === "1");

  const c2 = loadCtx();
  const av = c2.eval("worldAvatarGroupHTML({runId:'honglou_full',char:'林黛玉'})");
  t("首页世界头像直达聊天", av.indexOf("chatWith('honglou_full','林黛玉')") >= 0);
  t("首页世界头像不再绕角色详情", av.indexOf("charDetail(") < 0);

  const c3 = loadCtx({ store: mkStore({ nd_onboarded_v2: "skip",
    nd_world_v1: JSON.stringify({ runId: "honglou_full", name: "大观园", char: "林黛玉", at: 1 }) }) });
  const now = c3.eval("worldNowHTML()");
  t("首页「现在」空态给角色直达入口", now.indexOf("和 林黛玉 说句话") >= 0 && now.indexOf("chatWith('honglou_full','林黛玉')") >= 0);
}

/* ---------- 2. 价值墙原地配置 ---------- */
{
  const c = loadCtx({ cfg: {} });
  c.els["chat_in"].value = "你好，黛玉";
  c.eval("sendChat()");
  t("无 Key 发送时原地弹配置", !!c.els.qcfg && c.els.qcfg.classList.contains("on"));
  t("原地配置不跳设置页", c.NAV === "chat" && c.__navCalls.length === 0);
  t("原地配置不清空草稿", c.els["chat_in"].value === "你好，黛玉");
  t("原地配置没有真发出去", c.__sent.length === 0);
  const html = c.els.qcfg ? c.els.qcfg.innerHTML : "";
  t("配置面板含端点/模型/Key 三项", ["接口地址", "模型", "API Key"].every(s => html.indexOf(s) >= 0));
  t("配置面板是中文白话且说明不离开对话",
    html.indexOf("保存后回到现在这段对话") >= 0 && html.indexOf("保存，继续聊") >= 0);
  t("配置面板不把 Key 回显到 DOM", /id="qc_key"[^>]*value=""/.test(html));
}
{
  const c = loadCtx({ cfg: {} });
  c.eval("quickCfgOpen({from:'chat',draft:'草稿还在',runId:'honglou_full',name:'林黛玉'})");
  c.els.qc_base = mkEl("qc_base"); c.els.qc_model = mkEl("qc_model"); c.els.qc_key = mkEl("qc_key");
  c.els.qc_base_err = mkEl("qc_base_err"); c.els.qc_model_err = mkEl("qc_model_err"); c.els.qc_key_err = mkEl("qc_key_err");
  c.els.qc_base.value = "not-a-url"; c.els.qc_model.value = "gpt-4o-mini"; c.els.qc_key.value = "sk-new";
  c.eval("quickCfgSave()");
  t("非法端点不保存且面板不关", (c.__saved || []).length === 0
    && !!(c.els.qcfg && c.els.qcfg.classList.contains("on")));
  t("非法端点给字段级中文提示", c.els.qc_base_err.textContent.indexOf("http://") >= 0);

  c.els.qc_base.value = "https://api.example.com/v1"; c.els.qc_base_err.textContent = "";
  c.eval("quickCfgSave()");
  t("合法配置落盘", c.__cfg.base === "https://api.example.com/v1" && c.__cfg.model === "gpt-4o-mini" && c.__cfg.key === "sk-new");
  t("保存后关闭原地配置", !!(c.els.qcfg && !c.els.qcfg.classList.contains("on")));
  t("保存后仍在原对话不跳设置页", c.NAV === "chat" && c.__navCalls.length === 0);
  t("保存后草稿回到输入框", c.els["chat_in"].value === "草稿还在");
  t("保存后提示配好了可以继续聊", c.__toasts.some(s => s.indexOf("配好") >= 0));
}
{
  const c = loadCtx({ cfg: { model: "<img src=x onerror=alert(1)>" } });
  c.eval("quickCfgOpen({from:'chat'})");
  const html = c.els.qcfg ? c.els.qcfg.innerHTML : "";
  t("配置面板转义已有模型值", html.indexOf("<img src=x onerror=alert(1)>") < 0 && html.indexOf("&lt;img") >= 0);
}
{
  const c = loadCtx({ cfg: { base: "https://x/v1", key: "sk-old", model: "m" } });
  c.store.setItem("nd_resume_chat", JSON.stringify({ runId: "honglou_full", name: "林黛玉", draft: "回来的草稿" }));
  c.eval("quickCfgAfterSave()");
  t("去完整设置后保存能回到原角色", c.__chat === "honglou_full|林黛玉");
  t("回来后清掉恢复键并回填草稿",
    c.store.getItem("nd_resume_chat") == null && c.els["chat_in"].value === "回来的草稿");
}
{
  /* 多开场：chatWith 先弹开场选择，聊天输入框还没渲染，草稿要暂存到 showChat 后再回填。 */
  const c = loadCtx({ cfg: { base: "https://x/v1", key: "sk-old", model: "m" } });
  delete c.els["chat_in"];
  c.store.setItem("nd_resume_chat", JSON.stringify({ runId: "honglou_full", name: "林黛玉", draft: "等开场选完的草稿" }));
  c.eval("quickCfgAfterSave()");
  t("聊天未渲染时草稿先暂存", c.eval("window.__qcfgResumeDraft") === "等开场选完的草稿");
  c.els["chat_in"] = mkEl("chat_in");
  c.eval("quickCfgRestoreDraft()");
  t("聊天渲染后回填暂存草稿并清标记",
    c.els["chat_in"].value === "等开场选完的草稿" && !c.eval("window.__qcfgResumeDraft"));
}
{
  /* 设置页的快速配置入口保存时，若原本是「更多设置」过来的，也回原对话。 */
  const c = loadCtx({ cfg: { base: "https://x/v1", key: "sk-old", model: "m" } });
  c.store.setItem("nd_resume_chat", JSON.stringify({ runId: "honglou_full", name: "林黛玉", draft: "设置页快速配置的草稿" }));
  c.eval("quickCfgOpen({from:'settings'})");
  c.els.qc_base = mkEl("qc_base"); c.els.qc_model = mkEl("qc_model"); c.els.qc_key = mkEl("qc_key");
  c.els.qc_base_err = mkEl("qc_base_err"); c.els.qc_model_err = mkEl("qc_model_err"); c.els.qc_key_err = mkEl("qc_key_err");
  c.els.qc_base.value = "https://x/v1"; c.els.qc_model.value = "m"; c.els.qc_key.value = "";
  c.eval("quickCfgSave()");
  t("设置页快速配置保存也回原对话",
    c.__chat === "honglou_full|林黛玉" && c.store.getItem("nd_resume_chat") == null
    && c.els["chat_in"].value === "设置页快速配置的草稿");
}
{
  const c = loadCtx();
  t("设置页有快速配置入口", c.eval("typeof quickCfgSetCardHTML") === "function"
    && c.eval("quickCfgSetCardHTML()").indexOf("快速配置") >= 0
    && c.eval("quickCfgSetCardHTML()").indexOf("quickCfgOpen") >= 0);
  const app = read("app.js");
  t("设置页实际插入快速配置卡", app.indexOf("quickCfgSetCardHTML") >= 0);
  t("聊天页无 Key 提示可直接就地配置", read("js/app_chat_core.js").indexOf("quickCfgOpen") >= 0);
}

console.log(`first10: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
