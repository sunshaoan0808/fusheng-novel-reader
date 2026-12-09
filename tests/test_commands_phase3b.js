/* 小助手命令层三期 B1（备份域）回归 (2026-12-09)
 * 覆盖：backup_overview 盘点（包数/名单/收录数/配置只报有无）；
 * export_package 走 DISTILL_PACKAGE.exportPackage 真组装（体量/计数回执、
 * 指定方式与报错）。DISTILL_PACKAGE 打桩，exportPackage 形状仿真实实现。
 * 运行：node tests/test_commands_phase3b.js
 */
const fs = require("fs");
const vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const rp = f => fs.readFileSync(WWW + "/rp/" + f, "utf8");

let pass = 0, fail = 0;
const t = (name, cond) => { cond ? pass++ : (fail++, console.log("FAIL:", name)); };

const store = {};
const localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; },
  key: i => Object.keys(store)[i] || null,
  get length(){ return Object.keys(store).length; },
};
function mkEl(){
  return {innerHTML: "", textContent: "", value: "",
    style: {setProperty(){}, removeProperty(){}, getPropertyValue(){ return ""; }}, dataset: {},
    classList: {add(){}, remove(){}, toggle(){}, contains(){ return false; }},
    querySelector(){ return null; }, querySelectorAll(){ return []; },
    addEventListener(){}, removeEventListener(){}, appendChild(){}, remove(){},
    setAttribute(){}, getAttribute(){ return null; }, closest(){ return null; },
    scrollTo(){}, focus(){}};
}
const els = {};
const document = {
  body: mkEl(), head: mkEl(), documentElement: mkEl(),
  getElementById: id => els[id] || (els[id] = mkEl()),
  querySelector: sel => { const m = String(sel).match(/^#([\w-]+)$/); return m ? (els[m[1]] || (els[m[1]] = mkEl())) : null; },
  querySelectorAll: () => [],
  createElement: () => mkEl(),
  addEventListener(){}, removeEventListener(){},
};
const ctx = {
  localStorage, document,
  console: {log(){}, warn(){}, error(){}, info(){}},
  alert(){}, confirm(){ return true; }, prompt(){ return null; },
  setTimeout: () => 0, clearTimeout(){}, setInterval: () => 0, clearInterval(){},
  requestAnimationFrame: () => 0,
  fetch: () => Promise.reject(new Error("no net")),
  navigator: {userAgent: "node"},
  addEventListener(){}, scrollTo(){},
  Date, Math, JSON, RegExp, Object, Array, String, Number, Boolean,
  parseInt, parseFloat, Promise, Map, Set, Error,
};
ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
vm.createContext(ctx);
ctx.RP_LAZY = { ensureGroup: () => Promise.resolve(), groupReady: () => true };

const PKGS = {
  pkg_honglou: {id: "pkg_honglou", novel: "红楼梦测试", created: 1,
    characters: [{name: "林黛玉", aliases: [], importance: 9, count: 10},
                 {name: "薛宝钗", aliases: [], importance: 7, count: 5}],
    distillModes: {林黛玉: "full", 薛宝钗: "batch"}},
  pkg_shuihu: {id: "pkg_shuihu", novel: "水浒测试", created: 2,
    characters: [{name: "鲁智深", aliases: [], importance: 8, count: 8}],
    distillModes: {鲁智深: "full"}},
};
let exportCalls = [];
ctx.DISTILL_PACKAGE = {
  listPackages: () => Object.keys(PKGS).map(id => ({id: id, novel: PKGS[id].novel, created: PKGS[id].created})),
  getPackage: id => PKGS[id] || null,
  updatePackage: p => { PKGS[p.id] = p; },
  getCharacterCard: (pkgId, name) => (PKGS[pkgId] && PKGS[pkgId].characters.some(c => c.name === name))
    ? {name: name, _distill: {core_identity: name + "的身份"}} : null,
  listCharacterCards: pkgId => (PKGS[pkgId] ? PKGS[pkgId].characters.map(c =>
    ({name: c.name, hasCard: true})) : []),
  exportPackage: id => {
    exportCalls.push(id);
    const p = PKGS[id]; if(!p) return null;
    const chars = {};
    p.characters.forEach(c => { chars[c.name] = ctx.DISTILL_PACKAGE.getCharacterCard(id, c.name); });
    return {app: "fusheng", version: 1, pkg: {id: p.id, novel: p.novel}, characters: chars};
  },
};

["theme.js", "classics.js", "commands.js", "assistant.js"]
  .forEach(f => vm.runInContext(rp(f), ctx, {filename: f}));

const CMD = ctx.RP_COMMANDS;
const ASST = ctx.ASSISTANT;
async function callA(id, args){
  const c = CMD.get(id);
  if(!c) throw new Error("命令不存在: " + id);
  return await c.run(args || {}, {});
}

(async () => {
  t("注册表含 backup_overview/export_package",
    !!CMD.get("backup_overview") && !!CMD.get("export_package"));
  t("backup_overview 只读", CMD.get("backup_overview").ro === 1);
  t("export_package 写命令有 summary",
    !CMD.get("export_package").ro && typeof CMD.get("export_package").summary === "function");
  t("工具总数 46 旧 + 11 一期 + 6 二期 + 11 三期 = 74", Object.keys(ASST._tools).length === 74);

  let out = await callA("backup_overview");
  t("overview 报包数", typeof out === "string" && out.indexOf("剧本包：2 个") >= 0);
  t("overview 列书名与人数", out.indexOf("红楼梦测试") >= 0 && out.indexOf("2 位角色") >= 0);
  t("overview 报收录数", out.indexOf("经典收录：0 位") >= 0);
  t("overview 配置只报有无", out.indexOf("未配 Key") >= 0);
  t("overview 不回显 Key 明文", out.indexOf("nd_api_cfg") < 0);

  out = await callA("export_package", {novel: "红楼"});
  t("export 按 novel 命中", typeof out === "string" && out.indexOf("红楼梦测试") >= 0);
  t("export 调到真组装入口", exportCalls.length === 1 && exportCalls[0] === "pkg_honglou");
  t("export 回执带体量与计数", out.indexOf("完整备份 JSON") >= 0 && out.indexOf("2 位角色（2 位有完整卡）") >= 0);
  t("export 如实说明不贴全文", out.indexOf("不贴进聊天") >= 0);

  out = await callA("export_package", {});
  t("export 无参取最近的包", typeof out === "string" && out.indexOf("水浒测试") >= 0);
  out = await callA("export_package", {pkgId: "pkg_nope"});
  t("export 未知 pkgId 返回 {err}", !!out && typeof out.err === "string");
  out = await callA("export_package", {novel: "不存在的书"});
  t("export 未知书名返回 {err}", !!out && typeof out.err === "string");

  console.log("commands_phase3b: " + pass + " pass, " + fail + " fail");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("ERROR:", e && e.stack || e); process.exit(1); });
