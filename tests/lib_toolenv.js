/* 测试/文档共用：在 node vm 里加载小助手工具链（toolreg → commands → tools_ext → assistant）
 * 的最小宿主桩。被 tests/test_toolreg.js 与 tools/gen_tool_docs.js 共用。
 * 用法：const E = require("./lib_toolenv")(); E.ctx / E.ASST / E.REG / E.CMD / E.store */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const ROOT = path.resolve(__dirname, "..");
const WWW = fs.existsSync(path.join(ROOT, "assets/www")) ? "assets/www" : "www";
const rp = f => fs.readFileSync(path.join(ROOT, WWW, "rp", f), "utf8");

function mkEl(){
  return {innerHTML: "", textContent: "", value: "",
    style: {setProperty(){}, removeProperty(){}, getPropertyValue(){ return ""; }}, dataset: {},
    classList: {add(){}, remove(){}, toggle(){}, contains(){ return false; }},
    querySelector(){ return null; }, querySelectorAll(){ return []; },
    addEventListener(){}, removeEventListener(){}, appendChild(){}, remove(){},
    setAttribute(){}, getAttribute(){ return null; }, closest(){ return null; },
    scrollTo(){}, focus(){}};
}

function makeEnv(opts){
  opts = opts || {};
  const store = {};
  const localStorage = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; },
    key: i => Object.keys(store)[i] || null,
    get length(){ return Object.keys(store).length; },
  };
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
    __DATA__: opts.data || {index: [], runs: {}, rp_cards: {}},
  };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
  vm.createContext(ctx);
  ctx.RP_LAZY = { ensureGroup: () => Promise.resolve(), groupReady: () => true };
  (opts.pre || []).forEach(f => vm.runInContext(rp(f), ctx, {filename: f}));
  ["theme.js", "classics.js"].concat(opts.mid || [])
    .forEach(f => vm.runInContext(rp(f), ctx, {filename: f}));
  ["toolreg.js", "commands.js", "tools_ext.js", "assistant.js"]
    .forEach(f => vm.runInContext(rp(f), ctx, {filename: f}));
  return {ctx, store, ASST: ctx.ASSISTANT, REG: ctx.RP_TOOLREG, CMD: ctx.RP_COMMANDS, EXT: ctx.RP_TOOLS_EXT};
}
module.exports = makeEnv;
