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
els["c_model_sel"].value = "gpt-test";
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
  "${themeCardsHTML()}${settingsInstantHint()}",
  "${fontScaleCardsHTML()}${settingsInstantHint()}",
  "${fontCardsHTML()}${settingsInstantHint()}",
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

console.log(`settings_save: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
