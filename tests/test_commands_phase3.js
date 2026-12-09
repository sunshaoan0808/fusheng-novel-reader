/* 小助手命令层三期 A（外观域 + 经典收录域）回归 (2026-12-09)
 * 覆盖：9 条命令注册/合并、只读/写命令标记、summary 齐备；
 * 外观 5 条逐条真接 RP_THEME/RP_FONT/RP_MSGSTYLE 与 nd_font_scale 事实源
 * （写后读回校验、非法参数结构化报错）；收录 4 条逐条真接 ND_CLASSICS
 * （收录/取消/列架/设人设/清人设），含同名跨书歧义与未收录拦截。
 * DISTILL_PACKAGE 打桩（两包夹具，索引条目不带 characters——与真实
 * listPackages 形状一致，逼 commands 走 distillPkgGet 取全量包）。
 * 运行：node tests/test_commands_phase3.js
 */
const fs = require("fs");
const vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const rp = f => fs.readFileSync(WWW + "/rp/" + f, "utf8");

let pass = 0, fail = 0;
const t = (name, cond) => { cond ? pass++ : (fail++, console.log("FAIL:", name)); };

/* ---------- 沙盒 ---------- */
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

/* ---------- 剧本包夹具（两包；林黛玉同名跨书，薛宝钗只在红楼包） ---------- */
const PKGS = {
  pkg_honglou: {id: "pkg_honglou", novel: "红楼梦测试", created: 1,
    characters: [{name: "林黛玉", aliases: [], importance: 9, count: 10},
                 {name: "薛宝钗", aliases: [], importance: 7, count: 5}],
    distillModes: {林黛玉: "full", 薛宝钗: "batch"}},
  pkg_shuihu: {id: "pkg_shuihu", novel: "水浒测试", created: 2,
    characters: [{name: "林黛玉", aliases: [], importance: 5, count: 2},
                 {name: "鲁智深", aliases: [], importance: 8, count: 8}],
    distillModes: {林黛玉: "batch", 鲁智深: "full"}},
};
ctx.DISTILL_PACKAGE = {
  listPackages: () => Object.keys(PKGS).map(id => ({id: id, novel: PKGS[id].novel, created: PKGS[id].created})),
  getPackage: id => PKGS[id] || null,
  updatePackage: p => { PKGS[p.id] = p; },
  getCharacterCard: (pkgId, name) => (PKGS[pkgId] && PKGS[pkgId].characters.some(c => c.name === name))
    ? {_distill: {core_identity: name + "的身份", core_traits: "鲜明", speech_style: "有腔调", ooc_redline: "不可违背"}}
    : null,
};

/* ---------- 加载真实模块 ---------- */
["theme.js", "classics.js", "commands.js", "assistant.js"]
  .forEach(f => vm.runInContext(rp(f), ctx, {filename: f}));

const CMD = ctx.RP_COMMANDS;
const ASST = ctx.ASSISTANT;
const CLS = ctx.ND_CLASSICS;
async function callA(id, args){
  const c = CMD.get(id);
  if(!c) throw new Error("命令不存在: " + id);
  return await c.run(args || {}, {});
}

(async () => {
  /* ---------- 注册表 ---------- */
  const ids = ["get_appearance", "set_wallpaper", "set_font_scale",
    "set_fontset", "set_msg_style", "list_classics", "add_classic",
    "remove_classic", "set_assistant_persona"];
  ids.forEach(id => t("注册表含 " + id, !!CMD.get(id)));
  ids.forEach(id => t("assistant.TOOLS 已合并 " + id, !!ASST._tools[id]));
  t("set_theme 不重复注册（旧工具同名覆盖同事实源）",
    !CMD.get("set_theme") && !!ASST._tools["set_theme"]);
  t("工具总数 46 旧 + 11 一期 + 6 二期 + 15 三期 = 78", Object.keys(ASST._tools).length === 78);
  t("get_appearance/list_classics 只读",
    CMD.get("get_appearance").ro === 1 && CMD.get("list_classics").ro === 1);
  t("七条写命令均非只读且有 summary",
    ids.filter(id => id !== "get_appearance" && id !== "list_classics")
      .every(id => !CMD.get(id).ro && typeof CMD.get(id).summary === "function"));

  /* ---------- 外观：读 ---------- */
  let out = await callA("get_appearance");
  t("appearance 有主题行", typeof out === "string" && out.indexOf("主题：") >= 0);
  t("appearance 默认墨夜", out.indexOf("墨夜") >= 0);
  t("appearance 默认无框", out.indexOf("无框") >= 0);
  t("appearance 默认字号标准", out.indexOf("字号：标准") >= 0);
  t("appearance 列出可选主题", out.indexOf("松烟") >= 0);

  /* ---------- 外观：壁纸来源 ---------- */
  out = await callA("set_wallpaper", {source: "custom"});
  t("set_wallpaper custom 回执", typeof out === "string" && out.indexOf("自定义") >= 0);
  t("set_wallpaper 写回事实源", ctx.RP_THEME.getBgMode() === "custom" && store["nd_bg_src_v1"] === "custom");
  out = await callA("set_wallpaper", {source: "theme"});
  t("set_wallpaper 切回跟随主题", typeof out === "string" && ctx.RP_THEME.getBgMode() === "theme");
  out = await callA("set_wallpaper", {source: "nope"});
  t("set_wallpaper 非法来源返回 {err}", !!out && typeof out.err === "string");

  /* ---------- 外观：字号 ---------- */
  out = await callA("set_font_scale", {scale: 1.3});
  t("set_font_scale 回执带档名", typeof out === "string" && out.indexOf("特大") >= 0);
  t("set_font_scale 写回事实源", store["nd_font_scale"] === "1.3");
  out = await callA("set_font_scale", {scale: "小"});
  t("set_font_scale 认中文档名", typeof out === "string" && store["nd_font_scale"] === "0.9");
  out = await callA("set_font_scale", {scale: 2});
  t("set_font_scale 非法档返回 {err}", !!out && typeof out.err === "string");
  await callA("set_font_scale", {scale: 1});

  /* ---------- 外观：字体组 / 消息样式 ---------- */
  out = await callA("set_fontset", {font: "文楷"});
  t("set_fontset 回执", typeof out === "string" && out.indexOf("文楷") >= 0);
  t("set_fontset 写回事实源", ctx.RP_FONT.get() === "wenkai" && store["nd_fontset_v1"] === "wenkai");
  out = await callA("set_fontset", {font: "没这字体"});
  t("set_fontset 未知字体返回 {err}", !!out && typeof out.err === "string");
  out = await callA("set_msg_style", {style: "毛玻璃"});
  t("set_msg_style 回执", typeof out === "string" && out.indexOf("毛玻璃") >= 0);
  t("set_msg_style 写回事实源", ctx.RP_MSGSTYLE.get() === "glass" && store["nd_msgstyle_v1"] === "glass");
  out = await callA("set_msg_style", {style: "bubble"});
  t("set_msg_style 认英文 id", typeof out === "string" && ctx.RP_MSGSTYLE.get() === "bubble");
  out = await callA("set_msg_style", {style: "nope"});
  t("set_msg_style 非法样式返回 {err}", !!out && typeof out.err === "string");

  /* ---------- 收录：空架 ---------- */
  out = await callA("list_classics");
  t("list_classics 空架文案", typeof out === "string" && out.indexOf("收录架还是空的") >= 0);

  /* ---------- 收录：增 ---------- */
  out = await callA("add_classic", {name: "薛宝钗"});
  t("add_classic 回执", typeof out === "string" && out.indexOf("收录进经典收录架") >= 0);
  t("add_classic 写回事实源", CLS.isClassic("pkg_honglou", "薛宝钗"));
  out = await callA("add_classic", {name: "薛宝钗"});
  t("add_classic 重复收录有提示", typeof out === "string" && out.indexOf("已经在收录架上") >= 0);
  out = await callA("add_classic", {name: "林黛玉"});
  t("add_classic 同名跨书返回歧义 {err}", !!out && typeof out.err === "string" && out.err.indexOf("个剧本包都收录了") >= 0);
  out = await callA("add_classic", {name: "林黛玉", novel: "红楼"});
  t("add_classic 按 novel 消歧", typeof out === "string" && CLS.isClassic("pkg_honglou", "林黛玉"));
  out = await callA("add_classic", {name: "不存在的人"});
  t("add_classic 未知角色返回 {err}", !!out && typeof out.err === "string");
  out = await callA("add_classic", {name: "王熙凤", novel: "红楼"});
  t("add_classic 不在名单返回 {err}", !!out && typeof out.err === "string" && out.err.indexOf("名单里") >= 0);

  /* ---------- 收录：列架 ---------- */
  out = await callA("list_classics");
  t("list_classics 列出两人", typeof out === "string" && out.indexOf("薛宝钗") >= 0 && out.indexOf("林黛玉") >= 0);
  t("list_classics 带书名", out.indexOf("红楼梦测试") >= 0);

  /* ---------- 收录：设人设 ---------- */
  out = await callA("set_assistant_persona", {name: "鲁智深"});
  t("persona 未收录先拦截 {err}", !!out && typeof out.err === "string" && out.err.indexOf("还不在经典收录架上") >= 0);
  out = await callA("set_assistant_persona", {name: "薛宝钗"});
  t("persona 设置回执", typeof out === "string" && out.indexOf("人设换成") >= 0);
  const per = CLS.persona();
  t("persona 写回事实源", !!per && per.name === "薛宝钗" && typeof per.text === "string" && per.text.indexOf("身份") >= 0);
  out = await callA("list_classics");
  t("list_classics 标出当前人设", out.indexOf("当前小助手人设") >= 0);
  out = await callA("set_assistant_persona", {clear: true});
  t("persona 清除回执", typeof out === "string" && out.indexOf("恢复默认") >= 0);
  t("persona 清除读回为空", CLS.persona() === null);

  /* ---------- 收录：删 ---------- */
  out = await callA("remove_classic", {name: "薛宝钗"});
  t("remove_classic 回执", typeof out === "string" && out.indexOf("移出经典收录架") >= 0);
  t("remove_classic 写回事实源", !CLS.isClassic("pkg_honglou", "薛宝钗"));
  out = await callA("remove_classic", {name: "薛宝钗"});
  t("remove_classic 不在架返回 {err}", !!out && typeof out.err === "string");

  console.log("commands_phase3: " + pass + " pass, " + fail + " fail");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("ERROR:", e && e.stack || e); process.exit(1); });
