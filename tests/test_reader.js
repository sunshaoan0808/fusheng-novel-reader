/* app_reader.js（原著阅读器/书架上传）行为回归（polish/reader-qwen, 2026-12-18）。
 * 覆盖：P1 迟到 ensure 回调劫持视图；P2 程序化落点孤儿滚动；P3 坏进度数据空白页；
 *       P4 上传读取失败静默；P5 目录页滚动覆写正文进度；外加既有防御行为钉桩。
 * 手法：vm 沙盒装载 www/js/app_reader.js，DOM/FileReader/localStorage/timer/rAF 全桩。 */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const tests = [];
function t(name, fn) { tests.push([name, fn]); }

function defer() {
  const d = {};
  d.promise = new Promise((res, rej) => { d.resolve = res; d.reject = rej; });
  return d;
}

/* ---------- 沙盒环境 ---------- */
function mkEnv() {
  const env = {
    now: 100000,
    toasts: [], scrollCalls: [], scrollLis: [], listClicks: new Map(),
    __scrollHeight: 4000,
  };
  const timers = new Map(); let tid = 1;
  let scrollPos = 0;
  const rafQ = [];

  function mkClassList() {
    const s = new Set();
    return { add: c => s.add(c), remove: c => s.delete(c), contains: c => s.has(c) };
  }
  function mkEl() {
    return { style: {}, classList: mkClassList(), textContent: "", innerHTML: "",
      disabled: false, onclick: null, addEventListener(ev, cb) { (this._lis = this._lis || []).push([ev, cb]); } };
  }
  const view = mkEl(), titleEl = mkEl(), subEl = mkEl(), body = mkEl();
  view.querySelectorAll = sel => {
    const html = String(view.innerHTML);
    if (sel === ".rd-prev" || sel === ".rd-next")
      return (html.match(new RegExp(sel.slice(1), "g")) || []).map(() => mkEl());
    if (sel === ".rd-chitem") {
      return [...html.matchAll(/data-i="(\d+)"/g)].map(m => {
        const i = +m[1];
        return { getAttribute: a => (a === "data-i" ? String(i) : null),
          addEventListener: (ev, cb) => { if (ev === "click") env.listClicks.set(i, cb); } };
      });
    }
    return [];
  };
  const idEls = {};
  const fonts = { ready: defer().promise }; /* 不 resolve → 走 500ms 兜底路径,时序可控 */
  const document = {
    body,
    documentElement: { get scrollHeight() { return env.__scrollHeight; } },
    getElementById: id => {
      if (!new RegExp('id="' + id + '"').test(String(view.innerHTML))) return null;
      return idEls[id] || (idEls[id] = mkEl());
    },
    addEventListener: () => {}, /* 真浏览器 document 有;桩缺了会让 rdBindTap 抛,伪装成模块 bug */
    fonts,
  };
  const lsData = {};
  const localStorage = {
    getItem: k => (k in lsData ? lsData[k] : null),
    setItem: (k, v) => { lsData[k] = String(v); },
    removeItem: k => { delete lsData[k]; },
  };
  env.ls = lsData;
  env.localStorage = localStorage;
  env.setLs = (k, v) => { lsData[k] = typeof v === "string" ? v : JSON.stringify(v); };

  const windowObj = null; /* 浏览器里 window===globalThis: 下面 ctx.window=ctx, 否则模块的 window.rdGo=… 对裸引用不可见(假阴性) */
  const esc = s => String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const jq = s => String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/"/g, "&quot;")
    .replace(/\n/g, "\\n").replace(/\r/g, "\\r");

  /* FileReader 桩：env.readFile(ok) 手动驱动最后一次 readAsArrayBuffer 的成败 */
  function FR() { this.onload = null; this.onerror = null; this.result = null; FR.last = this; }
  FR.prototype.readAsArrayBuffer = function () {};
  env.readFile = ok => {
    const rd = FR.last;
    assert(rd, "没有 FileReader 实例");
    if (!ok) { if (rd.onerror) rd.onerror({}); return; }
    rd.result = { __text: "第一章\n正文A\n正文B" };
    rd.onload();
  };
  function TextDecoderStub(enc) {
    if (TextDecoderStub.__dead) throw new Error("codec missing: " + enc);
    this.enc = enc;
  }
  TextDecoderStub.prototype.decode = function (buf) {
    if (this.enc === "utf-8" && TextDecoderStub.__badUtf8) throw new Error("bad utf8");
    return buf.__text;
  };
  env.__TextDecoder = TextDecoderStub;

  const RP_ORIG = {
    ensure: id => { const d = defer(); RP_ORIG.calls.push({ id, d }); return d.promise; },
    calls: [],
    registry: () => RP_ORIG.__registry || [],
    splitChapters: () => [{ t: "第一章", x: "正文A" }],
    putUpload: () => { RP_ORIG.__puts = (RP_ORIG.__puts || 0) + 1;
      return RP_ORIG.__putFail ? Promise.reject(new Error("storage full")) : Promise.resolve(); },
    removeUpload: () => RP_ORIG.__delFail ? Promise.reject(new Error("busy")) : Promise.resolve(),
  };
  env.RP_ORIG = RP_ORIG;

  env.fireScroll = () => env.scrollLis.forEach(f => f());
  env.setScroll = y => { scrollPos = y; };
  Object.defineProperty(env, "scrollPos", { get: () => scrollPos, enumerable: true });

  const ctx = {
    console, JSON, Math, Number, String, Object, Array, RegExp, Error, Promise,
    parseInt, isNaN, encodeURIComponent, decodeURIComponent,
    setTimeout: (fn, ms) => { const id = tid++; timers.set(id, { fn, at: env.now + (ms || 0) }); return id; },
    clearTimeout: id => { timers.delete(id); },
    requestAnimationFrame: cb => { rafQ.push(cb); return rafQ.length; },
    addEventListener: (ev, fn) => { if (ev === "scroll") env.scrollLis.push(fn); },
    localStorage, document,
    innerHeight: 800,
    scrollTo: (x, y) => { scrollPos = y; env.scrollCalls.push(y); },
    Date: { now: () => env.now },
    TextDecoder: TextDecoderStub, FileReader: FR,
    RP_ORIG, esc, jq, icon: () => "□",
    view, titleEl, subEl,
    showRuns: () => { view.innerHTML = "RUNS PAGE"; },
    openRun: () => { view.innerHTML = "RUN PAGE"; },
    setNav: () => { view.innerHTML = "NAV"; },
    showStudyCoRead: () => {},
    rpToast: msg => env.toasts.push(String(msg)),
    uiConfirm: async () => true,
    __navGuard: fn => fn,
    __navToken: () => 0,
    __navStale: () => false,
    get scrollY() { return scrollPos; },
  };
  ctx.window = ctx; /* 与浏览器同构: 全局对象即 window */
  ctx.scrollTo = (x, y) => { scrollPos = y; env.scrollCalls.push(y); };
  /* 定时器推进：跑完所有到期项(含链式新增)；rAF 手动 flush(可嵌套,最多 3 轮) */
  env.flush = ms => {
    const target = env.now + ms;
    for (;;) {
      let next = null;
      for (const [id, it] of timers) if (it.at <= target && (!next || it.at < next[1].at)) next = [id, it];
      if (!next) break;
      timers.delete(next[0]);
      env.now = Math.max(env.now, next[1].at);
      next[1].fn();
    }
    env.now = target;
  };
  env.flushRaf = () => { for (let r = 0; r < 3; r++) { const q = rafQ.splice(0); q.forEach(f => f()); if (!rafQ.length) break; } };
  env.frame = () => rafQ.splice(0).forEach(f => f());
  env.tick = () => new Promise(res => setImmediate(res));

  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(WWW, "js", "app_reader.js"), "utf8"), ctx);
  env.api = vm.runInContext(
    "({ get RD(){ return RD; }, get active(){ return __rdActive; }, " +
    "openReader: window.openReader, rdExit: window.rdExit, rdGo: window.rdGo, " +
    "rdChapterList: window.rdChapterList, upShelfFile: window.upShelfFile, upShelfKeep: window.upShelfKeep, " +
    "upShelfDistill: window.upShelfDistill, upCardDel: window.upCardDel, " +
    "rdBackToText: window.rdBackToText, upCardDistill: window.upCardDistill, " +
    "uploadShelfHTML: window.uploadShelfHTML, rdSetFs: window.rdSetFs })", ctx);
  env.back = () => ctx.__backAction();
  env.view = view;
  return env;
}

const chapters = n => ({ title: "书名", chapters: Array.from({ length: n }, (_, i) => ({ t: "第" + (i + 1) + "章", x: "内容" + i + "\n第二行" })) });

/* ===== P1 迟到 ensure 回调不得劫持已退出的页面 ===== */
t("P1a 退出后迟到的成功回调不重写视图", async () => {
  const env = mkEnv();
  env.api.openReader("bk1", () => { env.view.innerHTML = "RUNS PAGE"; });
  env.api.rdExit();
  env.RP_ORIG.calls[0].d.resolve(chapters(3));
  await env.tick(); await env.tick();
  assert.equal(String(env.view.innerHTML), "RUNS PAGE",
    "退出后迟到回调把阅读器 DOM 写进了当前页: " + String(env.view.innerHTML).slice(0, 60));
});
t("P1b 退出后迟到的失败回调不写错误页", async () => {
  const env = mkEnv();
  env.api.openReader("bk1", () => { env.view.innerHTML = "RUNS PAGE"; });
  env.api.rdExit();
  env.RP_ORIG.calls[0].d.reject(new Error("network down"));
  await env.tick(); await env.tick();
  assert(!String(env.view.innerHTML).includes("原著打开失败"),
    "退出后迟到的 catch 把错误页盖到了当前页面");
});
t("P1c 正常流程(未退出)仍渲染", async () => {
  const env = mkEnv();
  env.api.openReader("bk1", () => {});
  env.RP_ORIG.calls[0].d.resolve(chapters(3));
  await env.tick(); await env.tick();
  assert(String(env.view.innerHTML).includes("rd_body"), "正常打开必须渲染正文");
});

/* ===== P2 落点等待期间退出 → 不得再程序化滚动 ===== */
t("P2 退出后排队的 rdLand 不再滚动新页", async () => {
  const env = mkEnv();
  env.setLs("nd_read_prog_v1", { bk1: { ch: 1, ratio: 0.5 } });
  env.api.openReader("bk1", () => { env.view.innerHTML = "RUNS PAGE"; });
  env.RP_ORIG.calls[0].d.resolve(chapters(3)); /* fonts.ready 桩不 resolve → 走 500ms 兜底 */
  await env.tick(); await env.tick();
  env.flush(500);            /* 兜底触发 start() → 双 rAF 已排队 */
  env.api.rdExit();          /* 落点前退出 */
  const n = env.scrollCalls.length;
  env.flushRaf();            /* 旧代码: rAF 回调在新页执行 scrollTo */
  env.flush(400);            /* 旧代码: 350ms 再校正 */
  assert.equal(env.scrollCalls.length, n, "退出后仍有程序化滚动: " + JSON.stringify(env.scrollCalls.slice(n)));
  assert.equal(env.scrollPos, 0, "新页被孤儿落点滚走了");
});

/* ===== P3 持久化坏进度不得把阅读器变死页 ===== */
t("P3a ch 为负数的坏进度回退到第 0 章", async () => {
  const env = mkEnv();
  env.setLs("nd_read_prog_v1", { bk1: { ch: -5, ratio: 0.3 } });
  env.api.openReader("bk1", () => {});
  env.RP_ORIG.calls[0].d.resolve(chapters(3));
  await env.tick(); await env.tick();
  assert.equal(env.api.RD.ch, 0, "坏 ch 未清洗: " + env.api.RD.ch);
  assert(String(env.view.innerHTML).includes("rd_body"), "阅读器停在加载死页(旧代码 ch=-1 早退)");
});
t("P3b ch 为字符串/ratio 为 null 的坏进度回退且不产生 NaN 滚动", async () => {
  const env = mkEnv();
  env.setLs("nd_read_prog_v1", { bk1: { ch: "2", ratio: null } });
  env.api.openReader("bk1", () => {});
  env.RP_ORIG.calls[0].d.resolve(chapters(3));
  await env.tick(); await env.tick();
  assert.equal(env.api.RD.ch, 0, "非整数 ch 未清洗: " + JSON.stringify(env.api.RD.ch));
  assert(String(env.view.innerHTML).includes("rd_body"));
  assert(env.scrollCalls.every(Number.isFinite), "NaN 落点漏进 scrollTo: " + JSON.stringify(env.scrollCalls));
});

/* ===== P4 上传读取失败必须有反馈, 不得静默 ===== */
t("P4a FileReader onerror 有提示", async () => {
  const env = mkEnv();
  env.api.upShelfFile({ files: [{ name: "甲.txt" }], value: "" });
  env.readFile(false); /* 旧代码根本没挂 onerror → 零反馈 */
  assert.equal(env.toasts.length, 1, "读取失败零反馈");
  assert(env.toasts[0].includes("读取"), "提示文案应说明读取失败: " + env.toasts[0]);
});
t("P4b 解码炸了(环境缺 codec)也有提示且不冒泡", async () => {
  const env = mkEnv();
  env.api.upShelfFile({ files: [{ name: "乙.txt" }], value: "" });
  env.__TextDecoder.__dead = true; /* utf-8 与 gb18030 构造都抛 */
  let threw = null;
  try { env.readFile(true); } catch (e) { threw = e; } /* 旧代码: onload 内异常冒泡 */
  assert(!threw, "onload 异常冒泡(旧代码行为): " + (threw && threw.message));
  assert.equal(env.toasts.length, 1, "解码失败应给提示");
});
t("P4c 非 UTF-8 正常回退 gb18030 且不弹错", async () => {
  const env = mkEnv();
  env.api.upShelfFile({ files: [{ name: "丙.txt" }], value: "" });
  env.__TextDecoder.__badUtf8 = true;
  env.readFile(true);
  assert.equal(env.toasts.length, 0, "回退成功不该报错");
  assert(String(env.view.innerHTML).includes("识别到"), "回退后应正常进入处理页");
});

/* ===== P5 目录页(正文不在屏)退出不得覆写正文进度 ===== */
t("P5 进目录→滚目录→退出, 存的仍是进目录前的正文位置", async () => {
  const env = mkEnv();
  env.api.openReader("bk1", () => {});
  env.RP_ORIG.calls[0].d.resolve(chapters(3));
  await env.tick(); await env.tick();
  env.setScroll(0);            /* 正文章首 */
  env.api.rdChapterList();     /* 进目录(此时已落盘 ratio=0) */
  env.setScroll(3000);         /* 用户滚目录 */
  env.view.innerHTML = "LIST"; /* 目录页不在屏标记(无 rd_body) */
  env.api.rdExit();            /* 旧代码: 拿目录 scrollY 覆写正文进度 */
  const prog = JSON.parse(env.ls.nd_read_prog_v1 || "{}").bk1 || {};
  assert(prog.ratio === undefined || prog.ratio <= 0.01,
    "目录滚动被存成正文进度: ratio=" + prog.ratio);
});

/* ===== 既有防御行为钉桩(应一直绿) ===== */
t("R1 进度 JSON 坏掉不炸, 从第 0 章打开", async () => {
  const env = mkEnv();
  env.setLs("nd_read_prog_v1", "{not json");
  env.api.openReader("bk1", () => {});
  env.RP_ORIG.calls[0].d.resolve(chapters(3));
  await env.tick(); await env.tick();
  assert.equal(env.api.RD.ch, 0);
  assert(String(env.view.innerHTML).includes("rd_body"));
});
t("R2 字号钳位: 坏值/越界都回 14..22", async () => {
  const env = mkEnv();
  env.setLs("nd_read_fs", "abc");
  env.api.rdSetFs(100);
  assert.equal(env.ls.nd_read_fs, "22");
  env.api.rdSetFs(-100);
  assert.equal(env.ls.nd_read_fs, "14");
});
t("R3 阅读器未激活时滚动监听不写进度", async () => {
  const env = mkEnv();
  env.api.openReader("bk1", () => {});
  env.RP_ORIG.calls[0].d.resolve(chapters(3));
  await env.tick(); await env.tick();
  env.api.rdExit();
  delete env.ls.nd_read_prog_v1;
  env.setScroll(1000);
  env.fireScroll();
  env.flush(500); /* 防抖 400ms 到期 */
  assert.equal(env.ls.nd_read_prog_v1, undefined, "退出后滚动仍覆写了进度");
});
t("R4 rdGo 越界拒绝, 目录点选可跳章", async () => {
  const env = mkEnv();
  env.api.openReader("bk1", () => {});
  env.RP_ORIG.calls[0].d.resolve(chapters(3));
  await env.tick(); await env.tick();
  env.api.rdGo(99);
  assert.equal(env.api.RD.ch, 0, "越界跳章未拦截");
  env.api.rdChapterList();
  assert(env.listClicks.has(2), "目录条目未绑定点击");
  env.listClicks.get(2)();
  assert.equal(env.api.RD.ch, 2);
  assert(String(env.view.innerHTML).includes("rd_body"), "点目录跳章后应回正文");
});
t("R5 书架卡标题做 HTML/JS 双上下文转义", async () => {
  const env = mkEnv();
  env.RP_ORIG.__registry = [{ id: "up_1", title: "<b>&'\"x", chapters: 3, chars: 1500 }];
  const html = env.api.uploadShelfHTML();
  assert(html.includes("&lt;b&gt;"), "展示位未走 esc");
  assert(html.includes("\\'") && html.includes("&quot;"), "onclick 内标题未走 jq");
});
t("R6 只上架阅读: 保存成功后回书架", async () => {
  const env = mkEnv();
  env.api.upShelfFile({ files: [{ name: "丁.txt" }], value: "" });
  env.readFile(true);
  env.api.upShelfKeep();
  await env.tick(); await env.tick();
  assert.equal(env.RP_ORIG.__puts, 1);
  assert.equal(String(env.view.innerHTML), "RUNS PAGE", "保存成功后应回到书架");
});

/* ===== R7 进度存储被写成非对象 JSON 时不得静默丢进度 ===== */
t("R7 nd_read_prog_v1 是数字标量时,新进度仍能写回", async () => {
  const env = mkEnv();
  env.ls.nd_read_prog_v1 = "5"; /* 合法 JSON 但不是对象: sloppy 下给数字挂属性会静默失败 */
  env.api.openReader("bk1", () => {});
  env.RP_ORIG.calls[0].d.resolve(chapters(3));
  await env.tick(); await env.tick();
  env.api.rdGo(1);       /* 切到第 1 章 */
  env.setScroll(1600);   /* 章内半页 (4000-800 → 0.5) */
  env.fireScroll();
  env.flush(500);        /* 防抖保存 */
  const prog = JSON.parse(env.ls.nd_read_prog_v1);
  assert(prog && typeof prog === "object", "进度表仍是标量: " + env.ls.nd_read_prog_v1);
  assert(prog.bk1 && prog.bk1.ch === 1 && Math.abs(prog.bk1.ratio - 0.5) < 0.01,
    "第1章半页位置未持久化: " + env.ls.nd_read_prog_v1);
});

/* ===== R8 localStorage 配额炸(写抛异常)不得冒泡打断阅读 ===== */
t("R8 setItem 抛 QuotaExceeded 时阅读流程不崩", async () => {
  const env = mkEnv();
  env.localStorage.setItem = (k, v) => {
    if (k === "nd_read_prog_v1") { env.__quotaHits = (env.__quotaHits || 0) + 1; throw new Error("QuotaExceeded"); }
  };
  let threw = null;
  try {
    env.api.openReader("bk1", () => {});
    env.RP_ORIG.calls[0].d.resolve(chapters(3));
    await env.tick(); await env.tick();
    env.api.rdGo(1);       /* rdGo 内 rdSaveProg → setItem 抛 */
    env.setScroll(800); env.fireScroll(); env.flush(500); /* 防抖保存也抛 */
  } catch (e) { threw = e; }
  assert(!threw, "配额异常冒泡打断阅读: " + (threw && threw.message));
  assert(env.__quotaHits >= 1, "测试桩未命中保存路径");
});

/* ===== R9 蒸馏它: 原文保存失败不得无声吞掉 ===== */
t("R9 putUpload 失败时蒸馏路径也有提示且不影响转场", async () => {
  const env = mkEnv();
  env.RP_ORIG.__putFail = true;
  env.api.upShelfFile({ files: [{ name: "戊.txt" }], value: "" });
  env.readFile(true);
  env.api.upShelfDistill();
  await env.tick(); await env.tick();
  assert.equal(String(env.view.innerHTML), "NAV", "仍应转入蒸馏页(行为不变)");
  assert(env.toasts.some(s => s.includes("保存失败") || s.includes("原文")),
    "原文落盘失败零反馈(旧代码 catch(()=>{})): " + JSON.stringify(env.toasts));
});

/* ===== R10 删除原文失败必须有提示,不得静默 ===== */
t("R10 removeUpload 失败时 toast 反馈", async () => {
  const env = mkEnv();
  env.RP_ORIG.__delFail = true;
  env.api.upCardDel("up_9", "某书");
  await env.tick(); await env.tick(); await env.tick();
  assert(env.toasts.some(s => s.includes("删除") || s.includes("失败")),
    "删除失败零反馈(旧代码无 catch): " + JSON.stringify(env.toasts));
});

/* ===== K 空/坏 chapters 的书不得把阅读器变死页 (openReader) ===== */
t("K1 ensure 返回空 chapters 时给空态而非死加载页", async () => {
  const env = mkEnv();
  env.api.openReader("bk1", () => {});
  env.RP_ORIG.calls[0].d.resolve({ title: "空书", chapters: [] }); /* 空白 txt 上传后 splitChapters 的真实产物 */
  await env.tick(); await env.tick();
  assert(!String(env.view.innerHTML).includes("正在打开"),
    "视图永久停在加载死页(旧代码 rdRenderChapter 早退): " + String(env.view.innerHTML).slice(0, 40));
  assert(String(env.view.innerHTML).includes("没有可读的原著"), "应走空态分支给返回按钮");
});
t("K2 chapters 非数组(坏 IDB 记录)同样给空态而非误导性报错", async () => {
  const env = mkEnv();
  env.api.openReader("bk1", () => {});
  env.RP_ORIG.calls[0].d.resolve({ title: "旧记录" }); /* 无 chapters 字段 */
  await env.tick(); await env.tick();
  assert(!String(env.view.innerHTML).includes("原著打开失败"),
    "旧代码 TypeError 掉 catch,报'打开失败'误导(数据其实在,只是坏)");
  assert(String(env.view.innerHTML).includes("没有可读的原著"), "应走空态分支");
});

/* ===== L 从目录回正文: 持久化坏 ratio 不得原样透传 rdLand ===== */
t("L 目录返回时坏/越界 ratio 被钳位,不产生 NaN 或越界落点", async () => {
  const env = mkEnv();
  env.api.openReader("bk1", () => {});
  env.RP_ORIG.calls[0].d.resolve(chapters(3));
  await env.tick(); await env.tick();
  env.setScroll(0);
  env.api.rdChapterList();
  env.view.innerHTML = "LIST";                            /* 目录页不在屏(无 rd_body) */
  env.setLs("nd_read_prog_v1", { bk1: { ch: 0, ratio: "9z" } }); /* 篡改/旧版写坏的进度 */
  env.api.rdBackToText();
  env.flush(600); env.flushRaf();
  assert(env.scrollCalls.every(Number.isFinite), "NaN 落点漏进 scrollTo: " + JSON.stringify(env.scrollCalls));
  env.setLs("nd_read_prog_v1", { bk1: { ch: 0, ratio: -3 } });
  env.api.rdBackToText();
  env.flush(600); env.flushRaf();
  assert(env.scrollCalls.every(y => y >= 0 && y <= 3200),
    "越界 ratio 未钳位: " + JSON.stringify(env.scrollCalls));
});

/* ===== K3 空 chapters 的书点"蒸馏"不得把空文本静默送进蒸馏流程 ===== */
t("K3 空 chapters 的书点蒸馏: 给反馈不转场,不白烧一轮蒸馏", async () => {
  const env = mkEnv();
  env.RP_ORIG.ensure = () => Promise.resolve({ title: "空书", chapters: [] });
  env.api.upCardDistill("up_1");
  await env.tick(); await env.tick();
  assert(env.toasts.some(s => s.includes("没有可读") || s.includes("原文")),
    "空书被静默送进蒸馏(旧代码): " + JSON.stringify(env.toasts));
  assert.notEqual(String(env.view.innerHTML), "NAV", "不应转入蒸馏页");
});

/* ===== K4 "只上架阅读"连点不得重复入库(书架塞出两本同名书) ===== */
t("K4 upShelfKeep 保存中再点不重复 putUpload,完成后状态正常", async () => {
  const env = mkEnv();
  const pend = defer();
  env.RP_ORIG.putUpload = () => { env.RP_ORIG.__puts = (env.RP_ORIG.__puts || 0) + 1; return pend.promise; };
  env.api.upShelfFile({ files: [{ name: "己.txt" }], value: "" });
  env.readFile(true);
  env.api.upShelfKeep();
  env.api.upShelfKeep(); /* 慢盘场景下的第二次点击:旧代码照样再存一遍 */
  assert.equal(env.RP_ORIG.__puts, 1, "连点重复入库: puts=" + env.RP_ORIG.__puts);
  pend.resolve();
  await env.tick(); await env.tick();
  assert.equal(String(env.view.innerHTML), "RUNS PAGE", "保存成功仍应回书架");
  env.api.upShelfKeep(); /* 完成后再点: 无 pick 不得旧事重提 */
  await env.tick();
  assert.equal(env.RP_ORIG.__puts, 1, "已清空后仍发起第二次保存");
});

/* ===== K5 保存失败后闸门必须拆开,允许重试点同一本书 ===== */
t("K5 putUpload 失败后重试能再入库,不锁死", async () => {
  const env = mkEnv();
  env.RP_ORIG.__putFail = true;
  env.api.upShelfFile({ files: [{ name: "庚.txt" }], value: "" });
  env.readFile(true);
  env.api.upShelfKeep();
  await env.tick(); await env.tick();
  assert(env.toasts.some(s => s.includes("保存失败")), "失败应有 toast");
  env.api.upShelfKeep(); /* 旧闸门若没拆,这次直接 return */
  await env.tick();
  assert.equal(env.RP_ORIG.__puts, 2, "失败后重试被闸门锁死: puts=" + env.RP_ORIG.__puts);
});

const progKey = "nd_read_prog_v1";
async function openSaved(env = mkEnv(), back = () => {}) {
  env.setLs(progKey, { B: { ch: 1, ratio: .75 }, C: { ch: 2, ratio: .5 } });
  env.api.openReader("B", back);
  env.RP_ORIG.calls[0].d.resolve(chapters(3));
  await env.tick();
  return env;
}
function land(env) { env.flush(500); env.flushRaf(); }

t("A1 读失败零写，恢复后重新合并其他书", async () => {
  const e = await openSaved(); land(e);
  const raw = e.ls[progKey], { getItem, setItem } = e.localStorage;
  let writes = 0;
  e.localStorage.setItem = (k, v) => { writes++; setItem(k, v); };
  e.localStorage.getItem = () => { e.localStorage.getItem = getItem; throw Error("blocked"); };
  e.setScroll(800); e.fireScroll(); e.flush(400);
  assert.equal(writes, 0);
  assert.equal(e.ls[progKey], raw);
  e.setLs(progKey, { ...JSON.parse(raw), D: { ch: 0, ratio: .1 } });
  e.api.rdExit();
  assert.deepStrictEqual(JSON.parse(e.ls[progKey]), {
    B: { ch: 1, ratio: .25 }, C: { ch: 2, ratio: .5 }, D: { ch: 0, ratio: .1 }
  });
});
t("A1 缺键可建表", async () => {
  const e = await openSaved(); land(e);
  delete e.ls[progKey]; e.api.rdExit();
  assert.equal(JSON.parse(e.ls[progKey]).B.ratio, .75);
});

t("A2 等字体时退出保留书签", async () => {
  const e = await openSaved(); e.api.rdExit();
  assert.equal(JSON.parse(e.ls[progKey]).B.ratio, .75);
});
t("A2 双帧之间进目录取消落点及校正", async () => {
  const e = await openSaved(); e.flush(500); e.frame(); e.api.rdChapterList();
  const n = e.scrollCalls.length; land(e); e.flush(400);
  assert.equal(e.scrollCalls.length, n);
  assert.equal(JSON.parse(e.ls[progKey]).B.ratio, .75);
});
t("A2 旧防抖不能写新章", async () => {
  const e = await openSaved(); e.fireScroll(); e.api.rdGo(2); land(e);
  assert.deepStrictEqual(JSON.parse(e.ls[progKey]).B, { ch: 1, ratio: .75 });
});
t("A2 落点后主动回顶允许存零", async () => {
  const e = await openSaved(); land(e); e.setScroll(0); e.api.rdExit();
  assert.equal(JSON.parse(e.ls[progKey]).B.ratio, 0);
});

t("A3 拒写后目录返回用本次位置，恢复后能保存", async () => {
  const e = await openSaved(); land(e); e.setScroll(800);
  const { setItem } = e.localStorage;
  e.localStorage.setItem = () => { throw Error("blocked"); };
  e.fireScroll(); e.flush(400); e.api.rdChapterList(); e.api.rdBackToText(); land(e);
  assert.equal(JSON.parse(e.ls[progKey]).B.ratio, .75);
  assert.equal(e.scrollPos, 800);
  assert.equal(e.toasts.length, 1);
  e.localStorage.setItem = setItem; e.api.rdExit();
  assert.equal(JSON.parse(e.ls[progKey]).B.ratio, .25);
});
t("A3 目录快照不跨章或开卷", async () => {
  const e = await openSaved(); land(e); e.setScroll(800);
  e.localStorage.setItem = () => { throw Error("blocked"); };
  e.api.rdChapterList(); e.api.rdGo(2); land(e); assert.equal(e.scrollPos, 0);
  e.api.openReader("B"); e.RP_ORIG.calls[1].d.resolve(chapters(3)); await e.tick();
  land(e); assert.equal(e.scrollPos, 2400);
});

for (const select of [false, true]) {
  t("A4 目录" + (select ? "选章" : "全局返回") + "后下一次返回退出", async () => {
    let exits = 0;
    const e = await openSaved(mkEnv(), () => { exits++; e.view.innerHTML = "OUT"; });
    land(e); e.api.rdChapterList();
    if (select) e.listClicks.get(2)(); else e.back();
    assert(e.api.active && e.view.innerHTML.includes("rd_body"));
    e.back(); land(e); e.flush(400);
    assert.equal(e.api.active, false);
    assert.equal(exits, 1); assert.equal(e.view.innerHTML, "OUT");
  });
}

for (const all of [false, true]) {
  t("A5 拒读" + (all ? "全部" : "字号") + "仍可打开并连续调整", async () => {
    const e = mkEnv(), { getItem } = e.localStorage;
    e.localStorage.getItem = k => {
      if (all || k === "nd_read_fs") throw Error("blocked");
      return getItem(k);
    };
    await openSaved(e);
    const raw = e.ls[progKey];
    assert(!e.view.innerHTML.includes("原著打开失败"));
    assert(e.view.innerHTML.includes("rd_body") && e.view.innerHTML.includes("18px"));
    e.api.rdSetFs(1); e.api.rdSetFs(1);
    assert.equal(e.ls.nd_read_fs, "20");
    e.api.rdGo(2); assert(e.view.innerHTML.includes("20px"));
    e.api.rdExit();
    if (all) assert.equal(e.ls[progKey], raw);
  });
}

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); pass++; console.log("ok  " + name); }
    catch (e) { fail++; console.log("FAIL " + name + " :: " + ((e && e.message) || String(e))); }
  }
  console.log(`\ntest_reader: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
