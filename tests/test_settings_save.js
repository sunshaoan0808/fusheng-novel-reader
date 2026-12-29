/* UI-⑦ 设置页保存语义统一回归（2026-12-08）
 * 契约：
 *   1) 按钮存的段：字段改动后，对应保存按钮出现脏标记（.dirty + 文案「保存（有改动）」）；
 *      保存成功后脏标记消失，并触发统一 toast「已保存」。
 *   2) 即时存的段：段尾有「改完即生效」标注（.seg-instant）。
 *   3) 不动字段 key / 默认值 / 设置项顺序，只做反馈层。
 * 假 DOM 风格沿用 tests/test_scrollhide.js。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const { APP_FILES } = require("./lib_appsrc.js");

function mkEl(){
  const listeners = {};
  const classes = new Set();
  const attrs = {};
  const el = {
    innerHTML: "", textContent: "", value: "", checked: false, id: "",
    style: {}, dataset: {},
    classList: {
      add(c){ classes.add(c); },
      remove(c){ classes.delete(c); },
      toggle(c, on){ if(on === undefined){ classes.has(c) ? classes.delete(c) : classes.add(c); } else { on ? classes.add(c) : classes.delete(c); } },
      contains(c){ return classes.has(c); }
    },
    addEventListener(t, fn){ (listeners[t] = listeners[t] || []).push(fn); },
    removeEventListener(t, fn){ const a = listeners[t]; if(a){ const i = a.indexOf(fn); if(i >= 0) a.splice(i, 1); } },
    __fire(t, ev){ (listeners[t] || []).slice().forEach(fn => { try{ fn(ev || {target: el, stopPropagation(){}, preventDefault(){}}); }catch(e){} }); },
    appendChild(){}, remove(){},
    setAttribute(k, v){ attrs[k] = String(v); },
    getAttribute(k){ return (k in attrs) ? attrs[k] : null; },
    removeAttribute(k){ delete attrs[k]; },
    querySelector(){ return null; }, querySelectorAll(){ return []; },
    closest(){ return null; }, scrollTo(){}, focus(){}, click(){}
  };
  return el;
}

const els = {};
const ls = (function(){ const m = {}; return {
  getItem: k => (k in m ? m[k] : null),
  setItem: (k, v) => { m[k] = String(v); },
  removeItem: k => { delete m[k]; },
  key: i => Object.keys(m)[i] || null,
  get length(){ return Object.keys(m).length; }
}; })();
const alerts = [];
const document = {
  body: mkEl(), head: mkEl(), documentElement: mkEl(),
  addEventListener(){},
  getElementById: id => els[id] || (els[id] = mkEl()),
  querySelector: sel => {
    const m = String(sel).match(/^#([\w-]+)$/);
    return m ? (els[m[1]] || (els[m[1]] = mkEl())) : null;
  },
  querySelectorAll: () => [],
  createElement: () => mkEl()
};
const ctx = {
  localStorage: ls, document, console,
  alert(msg){ alerts.push(msg); }, confirm(){ return true; }, prompt(){ return null; },
  setTimeout: () => 0, clearTimeout(){}, setInterval: () => 0, clearInterval(){},
  requestAnimationFrame: () => 0, fetch: () => Promise.reject(new Error("no net")),
  navigator: { userAgent: "node" }, addEventListener(){}, scrollTo(){},
  Image: function(){ return mkEl(); }
};
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);

const pre = ["data.js", "icons.js", "rp/escutil.js", "rp/prompt.js", "rp/persona.js", "rp/memory.js",
  "rp/tasks.js", "rp/cardwriter.js", "rp/ooc.js", "rp/chat.js", "rp/group.js", "rp/cardexport.js",
  "rp/cardimport.js", "rp/traverse.js", "rp/traverse2.js", "rp/heartbeat.js"];
for(const f of pre.concat(APP_FILES(WWW))){
  vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, {filename: f});
}

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const run = code => vm.runInContext(code, ctx);

/* 预置六个保存按钮：真实 DOM 里 getElementById 找不到会返回 null，
 * 假 DOM 会自动创建，先建好确保 bind 绑定的是后续测试操作的那一个。 */
function mkBtn(id, label){
  const b = mkEl(); b.id = id; b.textContent = label; b.setAttribute("data-label", label);
  els[id] = b; return b;
}
const B = {
  cfg: mkBtn("btn_save_cfg", "保存"),
  rpBase: mkBtn("btn_save_rp_base", "保存 RP 设置"),
  rpWs: mkBtn("btn_save_rp_ws", "保存 RP 设置"),
  rpDir: mkBtn("btn_save_rp_dir", "保存 RP 设置"),
  notify: mkBtn("btn_save_notify", "保存通知设置"),
  hb: mkBtn("btn_save_hb", "保存心跳设置")
};
const toast = mkEl(); toast.id = "rpToast"; els["rpToast"] = toast;

run("settingsBindDirty()");

/* ---------- 1. 改动字段 → 对应保存按钮出现脏标记 ---------- */
els["c_base"] = els["c_base"] || mkEl();
els["c_base"].value = "https://api.example.com/v1";
els["c_base"].__fire("input");
t("API 段改动后保存按钮出现脏标记", B.cfg.classList.contains("dirty") === true);
t("脏标记文案变「保存（有改动）」", B.cfg.textContent === "保存（有改动）");
t("脏标记不影响其它段按钮", B.rpBase.classList.contains("dirty") === false);

/* ---------- 2. saveCfgUI：保存后清脏 + toast ---------- */
["c_key", "c_model_sel", "c_model", "c_timeout", "c_asst1", "c_asst2", "c_img",
 "c_imgsrc", "c_imgbase", "c_imgkey", "c_tts", "c_voice"].forEach(id => { els[id] = els[id] || mkEl(); });
els["c_key"].value = "sk-test";
els["c_model_sel"].value = "gpt-test";
ls.setItem("nd_onboarded", "1");
toast.textContent = "";
run("saveCfgUI()");
t("saveCfgUI 保存后脏标记消失", B.cfg.classList.contains("dirty") === false);
t("saveCfgUI 保存后按钮文案复原", B.cfg.textContent === "保存");
t("saveCfgUI 保存后触发统一 toast「已保存」", toast.textContent === "已保存");

/* ---------- 3. 通知段：脏标记 → 保存 → 清脏 + toast ---------- */
els["r_notify_on"].__fire("change");
t("通知段改动后保存按钮出现脏标记", B.notify.classList.contains("dirty") === true);
els["r_notify_on"].checked = true;
els["r_notify_hours"].value = "6";
els["r_notify_tpl"].value = "{{npc_name}}：你回来了";
toast.textContent = "";
run("saveNotifyUI()");
t("saveNotifyUI 保存后脏标记消失", B.notify.classList.contains("dirty") === false);
t("saveNotifyUI 保存后触发统一 toast「已保存」", toast.textContent === "已保存");

/* ---------- 4. RP 三段共用 saveRpCfgUI：各段独立脏，保存后全部清 ---------- */
els["r_ctx"].__fire("input");
t("RP 基础段改动只点亮本段保存按钮", B.rpBase.classList.contains("dirty") === true && B.rpWs.classList.contains("dirty") === false);
els["r_ws_on"].__fire("change");
t("世界模拟段改动点亮本段保存按钮", B.rpWs.classList.contains("dirty") === true);
els["r_dir_on"].__fire("change");
t("导演段改动点亮本段保存按钮", B.rpDir.classList.contains("dirty") === true);
toast.textContent = "";
run("saveRpCfgUI()");
t("saveRpCfgUI 保存后三段脏标记全部消失",
  B.rpBase.classList.contains("dirty") === false && B.rpWs.classList.contains("dirty") === false && B.rpDir.classList.contains("dirty") === false);
t("saveRpCfgUI 保存后触发统一 toast「已保存」", toast.textContent === "已保存");

/* Reject only RP writes; verify the real form remains retryable. */
const rpKey = "nd_rp_cfg_v1";
for (const quota of [false, true]) {
  const setItem = ls.setItem;
  setItem(rpKey, JSON.stringify({temperature: 1.1, topP: 0.9}));
  els.r_temp.value = "0.7";
  els.r_topp.value = "0.8";
  els.r_temp.__fire("input");
  toast.textContent = "";
  ls.setItem = (k, v) => {
    if (k === rpKey) throw Object.assign(new Error("denied"), {name: quota ? "QuotaExceededError" : "Error"});
    setItem(k, v);
  };
  run("saveRpCfgUI()");
  t("RP 拒写提示失败而非成功", toast.textContent === (quota ? "存储空间已满，RP 设置未保存" : "RP 设置保存失败"));
  t("RP 拒写保留脏按钮与输入", B.rpBase.classList.contains("dirty") && els.r_temp.value === "0.7" && els.r_topp.value === "0.8");
  t("RP 拒写不改盘上旧值", JSON.parse(ls.getItem(rpKey)).temperature === 1.1);
  ls.setItem = setItem;
  run("saveRpCfgUI()");
  t("RP 重试写入原输入后才清脏报成功", !B.rpBase.classList.contains("dirty") && toast.textContent === "已保存" && JSON.parse(ls.getItem(rpKey)).temperature === 0.7);
}

/* Explicit choices must survive the same migrations on the next boot. */
const migrateRp = () => run("migrateRpCfgOnce(); migrateRpCfgCtxOnce(); migrateRpCfgOptCardsOnce(); migrateRpCfgNpcCastOnce()");
const rpChoices = () => JSON.stringify(run("[getRpCfg().maxContext, getRpCfg().respTokens, getRpCfg().optCards, getRpCfg().npcCast]"));
const entered = '[8192,512,false,false]';
const markers = ["_migCtx32k", "_migResp2000", "_migOptCardsOn", "_migNpcCastOn"];
for (const id of ["r_optcards", "r_dir_npccast"]) els[id].checked = false;
els.r_ctx.value = "8192";
els.r_resp.value = "512";
ls.removeItem(rpKey);
run("saveRpCfgUI()");
t("首次显式保存带齐四个迁移标记", markers.every(k => JSON.parse(ls.getItem(rpKey))[k] === 1));
migrateRp();
t("首次保存的四个明确选择重启后不变", rpChoices() === entered);

const previous = JSON.stringify(Object.assign({temperature: 1.1, sceneAutoMaxChat: 8}, Object.fromEntries(markers.map(k => [k, 1]))));
ls.setItem(rpKey, previous);
els.r_ctx.__fire("input");
toast.textContent = "";
const getItem = ls.getItem;
let denyRead = true;
ls.getItem = k => {
  if (k === rpKey && denyRead) { denyRead = false; throw new Error("read denied"); }
  return getItem(k);
};
run("saveRpCfgUI()");
ls.getItem = getItem;
t("一次读失败不覆盖配置、不清脏、不提示成功", ls.getItem(rpKey) === previous && B.rpBase.classList.contains("dirty") && toast.textContent !== "已保存");
run("saveRpCfgUI()");
migrateRp();
t("读恢复后重试保存并保留明确选择及非表单字段", rpChoices() === entered && JSON.parse(ls.getItem(rpKey)).sceneAutoMaxChat === 8 && toast.textContent === "已保存");

ls.setItem(rpKey, JSON.stringify({maxContext: 8192, respTokens: 512, optCards: false, npcCast: false}));
migrateRp();
t("真正旧配置仍正常升级", rpChoices() === '[32768,2000,true,true]');
const migrated = ls.getItem(rpKey);
const originalSet = ls.setItem;
let bootWrites = 0;
ls.setItem = (k, v) => { if (k === rpKey) bootWrites++; originalSet(k, v); };
migrateRp();
ls.setItem = originalSet;
t("成功迁移后下一次启动不再写", bootWrites === 0 && ls.getItem(rpKey) === migrated);

/* ---------- 5. 心跳段：脏标记 → 保存 → 清脏 + toast ---------- */
els["r_hb_on"].__fire("change");
t("心跳段改动后保存按钮出现脏标记", B.hb.classList.contains("dirty") === true);
els["r_hb_on"].checked = true;
els["r_hb_freq"].value = "mid";
els["r_hb_model"].value = "";
els["r_hb_items"].value = "检查是否想主动说话";
toast.textContent = "";
run("saveHbUI()");
t("saveHbUI 保存后脏标记消失", B.hb.classList.contains("dirty") === false);
t("saveHbUI 保存后触发统一 toast「已保存」", toast.textContent === "已保存");

/* ---------- 6. 即时段有「改完即生效」标注 ---------- */
const hint = run("settingsInstantHint()");
t("即时提示函数返回 .seg-instant 小字", hint.indexOf("seg-instant") >= 0 && hint.indexOf("改完即生效") >= 0);
const appSrc = fs.readFileSync(WWW + "/app.js", "utf8");
const instantPairs = [
  "${themeCardsHTML()}</div>${settingsInstantHint()}",
  "${fontScaleCardsHTML()}</div>${settingsInstantHint()}",
  "${fontCardsHTML()}</div>${settingsInstantHint()}",
  "tshadowCardsHTML()}</div>${settingsInstantHint()}",
  "chatstyleCardsHTML()}</div>${settingsInstantHint()}",
  "motionCardsHTML()}</div>${settingsInstantHint()}"
];
t("六个即时段都挂了「改完即生效」标注",
  instantPairs.every(p => appSrc.indexOf(p) >= 0));
t("按钮存段落仍保留保存按钮（未改成即时存）",
  ["btn_save_cfg", "btn_save_rp_base", "btn_save_rp_ws", "btn_save_rp_dir", "btn_save_notify", "btn_save_hb"]
    .every(id => appSrc.indexOf('id="' + id + '"') >= 0));

/* ---------- 7. 样式与归一（源码断言，假 DOM 测不到 CSS 渲染） ---------- */
const css = fs.readFileSync(WWW + "/ui42.css", "utf8");
t("脏标记变色规则 .btn.dirty 存在", /\.btn\.dirty\{/.test(css));
t("脏标记圆点规则 .btn.dirty::before 存在", /\.btn\.dirty::before\{/.test(css));
t("即时标注样式 .seg-instant 存在", /\.seg-instant\{/.test(css));
t("主 API 表单与 RP 段保存都归一到 settingsToast(\"已保存\")",
  (appSrc.match(/settingsToast\("已保存"\)/g) || []).length >= 2);
t("API 保存按钮全页唯一（apiSecHTML 不重复渲染）",
  (appSrc.match(/id="btn_save_cfg"/g) || []).length === 1);

/* ---------- 8. U5：配置完整性与引导接续 ---------- */
const API_STORE = "nd_api_cfg_v1";
const validBase = "https://api.example.com/v1";
function setApiForm(base, key, model, selected){
  els["c_base"].value = base;
  els["c_key"].value = key;
  els["c_model"].value = model;
  els["c_model_sel"].value = selected;
}
function seedApiCfg(cfg){ ls.setItem(API_STORE, JSON.stringify(cfg)); }
function resetU5Spies(){ run("__u5Steps.length=0;__u5Nav.length=0"); }
run("window.__u5Steps=[];window.__u5Nav=[];"
  + "window.showOnboard=s=>__u5Steps.push(s);"
  + "window.setNav=(nav,opt)=>__u5Nav.push([nav,opt]);");

/* 配置出口留下的未完成引导：空配置三项都报错，且不保存、不接续。 */
ls.removeItem("nd_onboarded");
ls.setItem("nd_onboard_state", "config");
seedApiCfg({});
setApiForm("", "", "", "");
toast.textContent = "";
resetU5Spies();
const emptyBefore = ls.getItem(API_STORE);
run("saveCfgUI()");
t("空配置同时给三个字段级提示",
  els["c_base_err"].textContent.indexOf("API 地址") >= 0
  && els["c_key_err"].textContent.indexOf("API Key") >= 0
  && els["c_model_err"].textContent.indexOf("模型") >= 0);
t("空配置不落盘也不提示已保存",
  ls.getItem(API_STORE) === emptyBefore && toast.textContent !== "已保存");
t("无效保存保留 config 中间态且不写完成标记",
  ls.getItem("nd_onboard_state") === "config" && !ls.getItem("nd_onboarded"));
t("无效保存不跳转也不接续引导",
  run("__u5Steps.length") === 0 && run("__u5Nav.length") === 0);

/* 每个关键项单独缺失，以及 URL 形态错误，都只拦无法调用的配置。 */
const invalidCases = [
  {name:"缺 API 地址", base:"", key:"sk-new", model:"m1", selected:"", err:"c_base_err", msg:"API 地址"},
  {name:"API 地址不是 URL", base:"api.example.com/v1", key:"sk-new", model:"m1", selected:"", err:"c_base_err", msg:"http://"},
  {name:"缺 API Key", base:validBase, key:"", model:"m1", selected:"", err:"c_key_err", msg:"API Key"},
  {name:"缺模型", base:validBase, key:"sk-new", model:"", selected:"", err:"c_model_err", msg:"模型"}
];
for(const c of invalidCases){
  ls.setItem("nd_onboarded", "1");
  seedApiCfg({});
  setApiForm(c.base, c.key, c.model, c.selected);
  toast.textContent = "";
  run("saveCfgUI()");
  t(c.name + "有字段级提示且中止保存",
    els[c.err].textContent.indexOf(c.msg) >= 0
    && ls.getItem(API_STORE) === "{}" && toast.textContent !== "已保存");
}

/* 日常编辑：Key 输入留空沿用旧 Key；手输模型清空可用下拉值；可选项允许清空。 */
ls.setItem("nd_onboarded", "1");
ls.removeItem("nd_onboard_state");
seedApiCfg({base:validBase, key:"sk-old", model:"old-model", imgModel:"dall-e-3", asstModel:"old-asst"});
setApiForm(validBase, "", "", "gpt-selected");
els["c_img"].value = "";
els["c_asst1"].value = "";
toast.textContent = "";
resetU5Spies();
run("saveCfgUI()");
const dailyCfg = JSON.parse(ls.getItem(API_STORE));
t("Key 输入留空仍沿用已保存 Key", dailyCfg.key === "sk-old");
t("手输模型清空时保存下拉模型", dailyCfg.model === "gpt-selected");
t("合法编辑仍可清空可选字段", dailyCfg.imgModel === "" && dailyCfg.asstModel === "");
t("有效日常保存清除字段错误并提示已保存",
  ["c_base_err", "c_key_err", "c_model_err"].every(id => !els[id].textContent)
  && toast.textContent === "已保存");
t("已完成引导的用户保存不跳转、不续引导、不写中间态",
  run("__u5Steps.length") === 0 && run("__u5Nav.length") === 0
  && !ls.getItem("nd_onboard_state"));

/* 未完成引导的有效保存：进入选角色页和第 2 步，但仍由用户完成后续引导。 */
ls.removeItem("nd_onboarded");
ls.setItem("nd_onboard_state", "config");
seedApiCfg({});
setApiForm(validBase, "sk-new", "m-new", "");
toast.textContent = "";
resetU5Spies();
run("saveCfgUI()");
t("有效配置真实落盘", JSON.parse(ls.getItem(API_STORE)).model === "m-new");
t("有效保存把 config 中间态推进为 role，且不提前完成",
  ls.getItem("nd_onboard_state") === "role" && !ls.getItem("nd_onboarded"));
t("有效保存回到选角色页", run("__u5Nav.length") === 1 && run("__u5Nav[0][0]") === "chat");
t("有效保存接续第 2 步引导", run("__u5Steps.length") === 1 && run("__u5Steps[0]") === 2);
t("接续前仍提示配置已保存", toast.textContent === "已保存");

console.log(`settings_save: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
