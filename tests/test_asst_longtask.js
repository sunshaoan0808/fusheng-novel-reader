/* 小助手长任务（蒸馏）可中断回归（先红后绿）：
 * A) 命令层 distill_start/upgrade 在助手停止信号到来时，只中止本轮新起的蒸馏 run，
 *    不误伤之前已在后台跑的其它 run；被中止后 execPending 立即收束（不卡到天荒地老）。
 * B) DISTILL_UI.abortRunning/runningIds 真行为：立 aborted、掐 AbortController、
 *    存断点，并让 startDistill 以「已中止」快速返回。
 * 运行: node tests/test_asst_longtask.js */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const rp = f => fs.readFileSync(WWW + "/rp/" + f, "utf8");
let pass = 0, fail = 0;
const t = (n, c, extra) => { c ? pass++ : (fail++, console.log("FAIL:", n + (extra !== undefined ? " " + JSON.stringify(extra) : ""))); };

function makeLS() {
  const mem = new Map();
  return {
    _mem: mem,
    getItem: k => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: k => mem.delete(k),
    key: i => Array.from(mem.keys())[i] || null,
    get length() { return mem.size; },
    clear: () => mem.clear(),
  };
}
function mkEl() {
  return { innerHTML: "", textContent: "", value: "", style: {}, dataset: {},
    firstElementChild: { style: {} },
    addEventListener() {}, removeEventListener() {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    querySelectorAll: () => [], querySelector: () => null, closest: () => null };
}

(async () => {
  /* ============ A) 命令层停止接线 + execPending 立即收束 ============ */
  {
    const localStorage = makeLS();
    const els = {};
    const document = {
      getElementById: id => els[id] || null,
      querySelectorAll: () => [], querySelector: () => null,
      addEventListener() {}, createElement: () => mkEl(),
    };
    const sb = {
      localStorage, document, console, Date, Math, JSON, RegExp, Object, Array, String, Number,
      parseInt, parseFloat, setTimeout, clearTimeout, Promise, Map, Set, AbortController, Error,
    };
    sb.window = sb; sb.globalThis = sb;
    vm.createContext(sb);
    sb.RP_LAZY = { ensureGroup: () => Promise.resolve(), groupReady: () => true };

    /* 假蒸馏入口：startDistill 开一个长任务，直到 abortRunning 才 resolve */
    const fake = {
      runs: {},
      runningIds() { return Object.keys(this.runs); },
      startDistill() {
        const id = "pkg_long";
        let resolveFn = null;
        const p = new Promise(res => { resolveFn = res; });
        this.runs[id] = { aborted: false, resolve: resolveFn, p };
        return p;
      },
      startUpgrade() { return Promise.resolve({ ok: false, reason: "stub" }); },
      abortRunning(ids) {
        const list = (ids && ids.length) ? ids : Object.keys(this.runs);
        let n = 0;
        list.forEach(id => {
          const r = this.runs[id];
          if (!r) return;
          r.aborted = true;
          delete this.runs[id];
          n++;
          if (r.resolve) r.resolve({ ok: false, reason: "已中止。已完成的块已保存，下次同样的书+角色+深度会从断点继续。" });
        });
        return n;
      },
    };
    /* 预先在后台跑着的另一个蒸馏（不是本轮起的） */
    fake.runs["pkg_other"] = { aborted: false, resolve: null, p: new Promise(() => {}) };
    sb.DISTILL_UI = fake;

    vm.runInContext(rp("commands.js"), sb, { filename: "commands.js" });
    vm.runInContext(rp("assistant.js"), sb, { filename: "assistant.js" });
    const A = sb.ASSISTANT;
    const CFG = { key: "sk-test", base: "https://llm.test/v1", model: "m" };

    let script = ['<tool>{"name":"distill_start","args":{}}</tool>'];
    const callChat = async () => script.shift() || "完成。";
    let r = await A.chat("帮我启动蒸馏", CFG, callChat, { runId: "r1" }, {});
    t("A1 distill_start 先出改动单", !!r.pending && r.pending.name === "distill_start");

    /* 构造可停止 hooks（与 UI asstHooks 同形） */
    let stopped = false;
    const stopHandlers = [];
    const hooks = {
      shouldStop: () => stopped,
      onStop: fn => { if (stopped) fn(); else stopHandlers.push(fn); },
      callChat: async () => "完成。",
    };
    const execP = A.execPending(CFG, callChat, { runId: "r1" }, hooks, {});
    /* 等 startDistill 真的开跑 */
    let waited = 0;
    while (!fake.runs["pkg_long"] && waited < 200) { await new Promise(r2 => setTimeout(r2, 5)); waited++; }
    t("A2 长任务已开跑", !!fake.runs["pkg_long"]);

    /* 发停止信号 */
    stopped = true;
    const hs = stopHandlers.splice(0);
    hs.forEach(fn => fn());

    const settled = await Promise.race([
      execP,
      new Promise(res => setTimeout(() => res("__TIMEOUT__"), 1500)),
    ]);
    t("A3 停止后 execPending 立即收束(不挂死)", settled !== "__TIMEOUT__");
    t("A4 本轮新起的蒸馏被中止", fake.runs["pkg_long"] === undefined && !fake.runs["pkg_long"]);
    t("A5 后台原有蒸馏未被误伤", !!fake.runs["pkg_other"] && fake.runs["pkg_other"].aborted === false);
    const upgrade = {DISTILL_UI:fake, ensureDistillPkg:async()=>{}, distillResolveCtx:()=>({pkg:{id:'pkg_long',characters:[{name:'甲'}]}}), distillPkgMode:()=> 'batch'};
    const source=rp('commands.js');
    vm.runInNewContext(['function distillStopWatch','async function cmdDistillUpgrade'].map(k=>source.slice(source.indexOf(k),source.indexOf('\n}',source.indexOf(k))+2)).join('\n'),upgrade);
    let stopUpgrade;
    fake.startUpgrade=function(){const p=this.startDistill(); if(stopUpgrade) stopUpgrade(); else this.runs.pkg_long.resolve({ok:true}); return p;};
    const result=await upgrade.cmdDistillUpgrade({name:'甲'},{onStop(fn){stopUpgrade=fn},isStopped:()=>true});
    t('A7 补蒸停止保留后台任务', !fake.runs.pkg_long && !!fake.runs.pkg_other && /已中止/.test(result));
    t("A6 收束结果带已停止文案", settled && typeof settled === "object" && /已停下|已中止/.test(String(settled.text || "")));
  }

  /* ============ B) DISTILL_UI.abortRunning 真行为 ============ */
  {
    const localStorage = makeLS();
    const view = mkEl();
    const sb = {
      localStorage, console, Date, Math, JSON, RegExp, Object, Array, String, Number,
      parseInt, parseFloat, setTimeout, clearTimeout, Promise, Map, Set, AbortController, Error,
      document: (function () {
        const map = {};
        return {
          getElementById: id => (id === "view" ? view : (map[id] || (map[id] = mkEl()))),
          querySelectorAll: () => [], querySelector: () => null,
          addEventListener() {}, createElement: () => mkEl(),
        };
      })(),
      rpToast() {}, rpToastOnce() {}, escH: s => String(s == null ? "" : s),
      DISTILL_CHUNK: { chunkNovel: text => [{ id: "ch001", stage: "early", text: text }] },
      DISTILL_ALIAS: { booknlpCluster: () => ({ direct: {}, cands: {} }), judgeAmbiguous: async () => ({}) },
      DISTILL_CORE: {
        distillNovel: function (chunks, chars, opts) {
          if (opts && opts.abortSignal && opts.abortSignal.aborted) return Promise.reject(new Error("已中止"));
          return new Promise(function (resolve, reject) {
            if (opts && opts.abortSignal && opts.abortSignal.addEventListener) {
              opts.abortSignal.addEventListener("abort", function () { reject(new Error("已中止")); });
            }
          });
        },
      },
    };
    sb.window = sb; sb.globalThis = sb;
    vm.createContext(sb);
    vm.runInContext(rp("distill_package.js"), sb, { filename: "distill_package.js" });
    vm.runInContext(rp("distill_ui.js"), sb, { filename: "distill_ui.js" });
    const UI = sb.DISTILL_UI, PKG = sb.DISTILL_PACKAGE;

    t("B1 导出 abortRunning/runningIds", typeof UI.abortRunning === "function" && typeof UI.runningIds === "function");

    /* 造一个准备状态 + 待蒸文本，让 onStartDistill 能真的开跑 */
    const text = "林黛玉说道：你好。薛宝钗笑道：好。".repeat(3);
    const pkg = PKG.createPackage("测试书");
    pkg.characters = [{ name: "林黛玉", aliases: [], importance: 9, count: 10 }];
    PKG.updatePackage(pkg);
    const fileName = "测试书";
    let h = 5381;
    for (let i = 0; i < fileName.length; i++) h = ((h << 5) + h + fileName.charCodeAt(i)) | 0;
    const prepKey = "nd_distill_prep_" + (h >>> 0).toString(36);
    localStorage.setItem(prepKey, JSON.stringify({
      fileName, textLen: text.length, step: 2, depth: "full",
      discovered: pkg.characters,
      selected: { 林黛玉: true }, charModes: { 林黛玉: "full" },
      plan: null, pkgId: pkg.id, ts: 1,
    }));
    sb.__PENDING_UPLOAD__ = { text: text, title: fileName };
    UI.show();
    t("B2 准备状态已恢复", UI.runningIds().length === 0);

    const p = UI.startDistill();
    let waited = 0;
    while (UI.runningIds().length === 0 && waited < 200) { await new Promise(r => setTimeout(r, 5)); waited++; }
    t("B3 蒸馏 run 已注册", UI.runningIds().length === 1 && UI.runningIds()[0] === pkg.id, UI.runningIds());

    const n = UI.abortRunning([pkg.id]);
    t("B4 abortRunning 命中 1 个 run", n === 1, n);
    const res = await Promise.race([
      p,
      new Promise(r => setTimeout(() => r("__TIMEOUT__"), 1500)),
    ]);
    t("B5 中止后 startDistill 快速返回", res !== "__TIMEOUT__");
    t("B6 返回结构化已中止结果", res && res.ok === false && /已中止/.test(String(res.reason || "")), res);
    t("B7 run 已清理", UI.runningIds().length === 0, UI.runningIds());
  }

  console.log(`asst_longtask: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("ERROR:", e && e.stack || e); process.exit(1); });
