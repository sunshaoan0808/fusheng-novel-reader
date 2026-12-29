/* 聊天内快速切换模型回归 (2026-12-08, UI 易用性清单第 ① 条)
 * 覆盖：
 *   1) 无用途指派时写回 nd_api_cfg_v1.model，getCfg 立即读到新模型；
 *   2) chat 用途指派有效时写回 nd_llm_roles_v1.chat.model，旧表单不被误改；
 *   3) 入口显示当前模型、选择层含手动输入与模型列表；
 *   4) 单聊/群聊/穿越三处抽屉都接入了 chatModelEntryHTML()；
 *   5) 发送路径每次重读 getCfg（切换后下一条消息立即生效）。
 * 零依赖：Node vm 按真实加载顺序载入 rp/llm_roles.js + js/app_chat_core.js。 */
const fs = require("fs");
const vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

function sandbox(fixtures) {
  const mem = new Map();
  Object.keys(fixtures || {}).forEach(k => mem.set(k, JSON.stringify(fixtures[k])));
  const localStorage = {
    getItem: k => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: k => mem.delete(k),
    key: i => Array.from(mem.keys())[i] || null,
    get length() { return mem.size; },
    clear: () => mem.clear()
  };
  const sb = { localStorage, console, Date, Math, JSON, RegExp, Object, Array, String, Number,
    parseInt, parseFloat, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {},
    Promise, Map, Set };
  const ctx = vm.createContext(sb);
  sb.window = sb; sb.globalThis = sb;
  return ctx;
}
function load(sb) {
  vm.runInContext(fs.readFileSync(WWW + "/rp/llm_roles.js", "utf8"), sb, { filename: "llm_roles.js" });
  vm.runInContext(fs.readFileSync(WWW + "/js/app_chat_core.js", "utf8"), sb, { filename: "app_chat_core.js" });
}
const run = (sb, expr) => vm.runInContext(expr, sb);

/* ---------- 1. 无指派：写回旧表单 nd_api_cfg_v1 ---------- */
{
  const sb = sandbox({
    nd_api_cfg_v1: { base: "https://legacy/v1", key: "LK", model: "legacy-a" },
    nd_llm_providers_v1: [],
    nd_llm_roles_v1: { chat: null, distill: null, image: null, tts: null },
    nd_models: ["legacy-a", "legacy-b"]
  });
  load(sb);
  t("legacy: 初始生效模型", run(sb, "getCfg().model") === "legacy-a");
  const st = run(sb, "chatModelState()");
  t("legacy: 来源为旧接口", st.source === "legacy");
  t("legacy: 列表来自 nd_models", st.models.indexOf("legacy-b") >= 0);
  t("legacy: 切换返回成功", run(sb, "applyChatModel('legacy-b')") === true);
  t("legacy: getCfg 立即生效", run(sb, "getCfg().model") === "legacy-b");
  const saved = JSON.parse(sb.localStorage.getItem("nd_api_cfg_v1"));
  t("legacy: 存储写回 nd_api_cfg_v1.model", saved.model === "legacy-b" && saved.base === "https://legacy/v1");
  t("legacy: 不误写角色表", JSON.parse(sb.localStorage.getItem("nd_llm_roles_v1")).chat === null);
}

/* ---------- 2. chat 指派有效：写回 nd_llm_roles_v1.chat.model ---------- */
{
  const sb = sandbox({
    nd_api_cfg_v1: { base: "https://legacy/v1", key: "LK", model: "legacy-a" },
    nd_llm_providers_v1: [{ id: "p1", name: "主厂", base: "https://role/v1", key: "RK", models: ["m1", "m2"] }],
    nd_llm_roles_v1: { chat: { pid: "p1", model: "m1" }, distill: null, image: null, tts: null }
  });
  load(sb);
  t("role: 初始生效模型走指派", run(sb, "getCfg().model") === "m1");
  const st = run(sb, "chatModelState()");
  t("role: 来源为用途指派", st.source === "role" && st.pid === "p1" && st.provider === "主厂");
  t("role: 模型列表来自厂家", st.models.join(",") === "m1,m2");
  t("role: 切换返回成功", run(sb, "applyChatModel('m2')") === true);
  t("role: getCfg 立即生效", run(sb, "getCfg().model") === "m2");
  const roles = JSON.parse(sb.localStorage.getItem("nd_llm_roles_v1"));
  t("role: 写回 chat.model 且厂家不变", roles.chat.model === "m2" && roles.chat.pid === "p1");
  t("role: 同步旧表单模型", JSON.parse(sb.localStorage.getItem("nd_api_cfg_v1")).model === "m2");
  t("role: 手动模型名同样生效",
    run(sb, "applyChatModel('m3-manual')") === true && run(sb, "getCfg().model") === "m3-manual");

  const entry = run(sb, "chatModelEntryHTML()");
  t("入口: 显示当前模型名", entry.indexOf("当前模型：") >= 0 && entry.indexOf("m3-manual") >= 0);
  t("入口: 点击打开选择层", entry.indexOf("openChatModelPicker()") >= 0);
  const picker = run(sb, "chatModelPickerHTML()");
  t("选择层: 有手动输入框", picker.indexOf('id="mp_manual"') >= 0);
  t("选择层: 列出厂家模型", picker.indexOf("m1") >= 0 && picker.indexOf("m2") >= 0);
  t("选择层: 标出当前模型", picker.indexOf("当前") >= 0 && picker.indexOf("m3-manual") >= 0);
}

/* ---------- 3. 接线守卫：三处抽屉 + 发送时重读 getCfg ---------- */
{
  const core = fs.readFileSync(WWW + "/js/app_chat_core.js", "utf8");
  const group = fs.readFileSync(WWW + "/js/app_group.js", "utf8");
  const app = fs.readFileSync(WWW + "/app.js", "utf8");
  const plot = fs.readFileSync(WWW + "/js/app_plotline.js", "utf8");
  t("单聊抽屉接入模型入口", /<h3>本次聊天设置<\/h3>\s*<div id="chat_model_slot"><\/div>/.test(core)
    && core.indexOf("mountChatModelEntry();") >= 0);
  t("群聊抽屉接入模型入口", /<h3>聊天<\/h3>\s*<div id="chat_model_slot"><\/div>/.test(group)
    && group.indexOf("mountChatModelEntry();") >= 0);
  t("穿越抽屉接入模型入口", /<h3>穿越<\/h3>\s*<div id="chat_model_slot"><\/div>/.test(app)
    && app.indexOf("mountChatModelEntry();") >= 0);
  t("发送路径每次重读 getCfg（切换后下一条立即生效）",
    /window\.sendChatText = async \(text,replacement\)=>\{[\s\S]{0,500}const cfg = getCfg\(\)/.test(plot));
}

console.log("chat_model_switch: " + pass + " pass, " + fail + " fail");
process.exit(fail ? 1 : 0);
