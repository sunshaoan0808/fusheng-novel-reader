"use strict";
/* T-3（2026-12-13 审计 §3/§7）：API Key 不跨地址。
 * 场景：用户在设置页把接口地址从 A 改到 B、Key 输入框留空（"留空 = 沿用已保存的 Key"）。
 * 旧实现会把 A 的 Key 原样发给 B —— 凭证泄露给另一家服务。这里钉住三条：
 *   1) RP_KEYBIND.resolveKey 在 base 变更且未重填时返回空（保存路径）；
 *   2) getCfg 读到"Key 归属地址 ≠ 当前 base"的历史/异常数据时丢弃 Key（请求组装路径）；
 *   3) 同址（含末尾斜杠差异）仍沿用旧 Key，显式重填的新 Key 正常使用。 */
const fs = require("fs"), vm = require("vm");
const assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

let pass = 0, fail = 0;
const t = (n, fn)=>{ try{ fn(); pass++; console.log("ok -", n); }catch(e){ fail++; console.log("FAIL:", n, "-", e && e.message || e); } };

/* ---- 装载 keybind.js（浏览器里由 index.html 在 apihdr.js 之后加载）---- */
const store = {};
const localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v)=>{ store[k] = String(v); },
  removeItem: k=>{ delete store[k]; },
};
const kbCtx = {console, localStorage};
kbCtx.window = kbCtx; kbCtx.globalThis = kbCtx;
vm.createContext(kbCtx);
vm.runInContext(fs.readFileSync(WWW + "/rp/keybind.js", "utf8"), kbCtx, {filename: "keybind.js"});
const KB = kbCtx.RP_KEYBIND;

/* ---- 抽取 getCfg（真实请求配置解析入口，chat.js 的 cfg 就来自它）---- */
function extractFn(src, header){
  const at = src.indexOf(header);
  if(at < 0) throw new Error("not found: " + header);
  let d = 0;
  for(let k = src.indexOf("{", at); k < src.length; k++){
    if(src[k] === "{") d++;
    else if(src[k] === "}"){ d--; if(!d) return src.slice(at, k + 2); }  /* 含箭头函数收尾的 }; */
  }
  throw new Error("unbalanced: " + header);
}
const coreSrc = fs.readFileSync(WWW + "/js/app_chat_core.js", "utf8");
const getCfgSrc = extractFn(coreSrc, "const getCfg = ()=>{").replace(/;\s*$/, "");
const gctx = {console, localStorage};
gctx.window = gctx; gctx.globalThis = gctx;
vm.createContext(gctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/keybind.js", "utf8"), gctx);
vm.runInContext("RP_KEYBIND = globalThis.RP_KEYBIND;", gctx);
vm.runInContext('var CFG_KEY = "nd_api_cfg_v1";', gctx); /* getCfg 依赖的模块级常量 */
vm.runInContext("var getCfg = " + getCfgSrc.replace(/^const getCfg = /, "") + ";", gctx);

/* chat.js 组装 Authorization 的口径（key 非空才带头） */
const authOf = cfg => (cfg && cfg.key ? "Bearer " + cfg.key : "");

t("同址（含末尾斜杠差异）沿用旧 Key", ()=>{
  const key = KB.resolveKey({base: "https://api.a.cn/v1", key: "sk-A", keyBase: "https://api.a.cn/v1"}, "https://api.a.cn/v1/", "");
  assert.strictEqual(key, "sk-A");
});
t("base 变更 + 未重填 Key => resolveKey 返回空", ()=>{
  const key = KB.resolveKey({base: "https://api.a.cn/v1", key: "sk-A", keyBase: "https://api.a.cn/v1"}, "https://api.b.cn/v1", "");
  assert.strictEqual(key, "");
});
t("base 变更 + 显式重填 Key => 用新 Key", ()=>{
  const key = KB.resolveKey({base: "https://api.a.cn/v1", key: "sk-A", keyBase: "https://api.a.cn/v1"}, "https://api.b.cn/v1", "sk-B");
  assert.strictEqual(key, "sk-B");
});
t("旧数据无 keyBase：同址沿用（迁移信任一次），跨址丢弃", ()=>{
  assert.strictEqual(KB.resolveKey({base: "https://api.a.cn/v1", key: "sk-A"}, "https://api.a.cn/v1", ""), "sk-A");
  assert.strictEqual(KB.resolveKey({base: "https://api.a.cn/v1", key: "sk-A"}, "https://api.b.cn/v1", ""), "");
});
t("scope: Key 归属地址与 base 不一致时丢弃", ()=>{
  const c = KB.scope({base: "https://api.b.cn/v1", key: "sk-A", keyBase: "https://api.a.cn/v1"});
  assert.strictEqual(c.key, "");
});
t("scope: 一致时保留", ()=>{
  const c = KB.scope({base: "https://api.a.cn/v1/", key: "sk-A", keyBase: "https://api.a.cn/v1"});
  assert.strictEqual(c.key, "sk-A");
});

/* ---- 端到端：base 变更后的存储 → getCfg → Authorization ---- */
t("端到端: 改地址留空 Key 后，Authorization 不带旧地址的 Key", ()=>{
  const prev = {base: "https://api.a.cn/v1", key: "sk-A", keyBase: "https://api.a.cn/v1"};
  const newBase = "https://api.b.cn/v1";
  const savedKey = KB.resolveKey(prev, newBase, "");
  store["nd_api_cfg_v1"] = JSON.stringify({base: newBase, key: savedKey, keyBase: savedKey ? newBase : ""});
  const cfg = vm.runInContext("getCfg()", gctx);
  assert.strictEqual(cfg.base, newBase);
  assert.strictEqual(cfg.key, "");
  assert.strictEqual(authOf(cfg), "", "不得给新地址带旧 Key");
});
t("端到端: 历史数据 Key 跨地址（keyBase 不一致）读取即丢弃", ()=>{
  store["nd_api_cfg_v1"] = JSON.stringify({base: "https://api.b.cn/v1", key: "sk-A", keyBase: "https://api.a.cn/v1"});
  const cfg = vm.runInContext("getCfg()", gctx);
  assert.strictEqual(cfg.key, "");
  assert.strictEqual(authOf(cfg), "");
});
t("端到端: 同址正常配置仍带 Key", ()=>{
  store["nd_api_cfg_v1"] = JSON.stringify({base: "https://api.a.cn/v1/", key: "sk-A", keyBase: "https://api.a.cn/v1"});
  const cfg = vm.runInContext("getCfg()", gctx);
  assert.strictEqual(authOf(cfg), "Bearer sk-A");
});

/* ---- 接线：三条保存入口都必须调用 RP_KEYBIND.resolveKey（防只修读取层）---- */
t("接线: 设置页/快速配置/命令面板都走 resolveKey", ()=>{
  const app = fs.readFileSync(WWW + "/app.js", "utf8");
  const quick = fs.readFileSync(WWW + "/js/app_quickcfg.js", "utf8");
  const cmds = fs.readFileSync(WWW + "/rp/commands.js", "utf8");
  assert(/RP_KEYBIND\.resolveKey\(prev, base, typed\)/.test(app), "设置页 saveCfgUI");
  assert(/RP_KEYBIND\.resolveKey\(prev, base, typed\)/.test(quick), "快速配置 quickCfgSave");
  assert(/key === "base"[\s\S]{0,400}RP_KEYBIND\.resolveKey\(raw, nv, ""\)/.test(cmds), "命令面板改 base");
});
t("接线: index.html 在 chat/app 之前加载 rp/keybind.js", ()=>{
  const html = fs.readFileSync(WWW + "/index.html", "utf8");
  const kb = html.indexOf('src="rp/keybind.js"');
  assert(kb > 0, "keybind.js 未挂载");
  assert(kb < html.indexOf('src="rp/chat.js"'), "必须先于 chat.js");
});
t("多厂家: 厂家记录带 keyBase，改址未重填则清 Key", ()=>{
  const src = fs.readFileSync(WWW + "/rp/llm_roles.js", "utf8");
  assert(/keyBase: key \? base : ""/.test(src), "addProvider 记录 keyBase");
  assert(/a\[i\]\.keyBase = a\[i\]\.base/.test(src), "重填 Key 时更新 keyBase");
  assert(/a\[i\]\.key = ""; a\[i\]\.keyBase = ""/.test(src), "改址未重填时清 Key");
});

console.log("\nllm_key_scope:", pass, "pass,", fail, "fail");
process.exit(fail ? 1 : 0);
