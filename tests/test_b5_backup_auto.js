/* B5 自动备份与保留 (2026-12-13)
 * 验收：三触发口径（退后台 6h 节流 + dirty 闸门、启动 24h、关键操作不受节流）；
 *       真跑 B1+B2 出包并按桥口径落盘（文件名 fusheng-backup-YYYYMMDD-HHMM.fusheng.zip）；
 *       保留策略（第 6 份删最旧、总量超限删最旧、手动份绝不删）；
 *       失败写 nd_backup_health{lastFail,error} 不静默、成功写 lastOk 且清脏；
 *       nd_backup_cfg.auto 关时三个自动触发一律不跑；
 *       markCritical 置脏 + 有界等待，清空入口 __wipeAllData 被包住（先备份后清）。
 * 全假：假桥（write/list/delete 全在内存）、假时钟（now 注入）、假 store/localStorage。
 * 不依赖 assets/www，也不需要 Android。 */
"use strict";
const path = require("path");
const fs = require("fs");
const ROOT = process.cwd();
const WWW = fs.existsSync(path.join(ROOT, "assets/www")) ? "assets/www" : "www";
const B1 = require(path.join(ROOT, WWW, "rp/backup.js"));
const B2 = require(path.join(ROOT, WWW, "rp/backup_pkg.js"));
global.RP_BACKUP = B1;
global.RP_BACKUP_PKG = B2;
const AUTO = require(path.join(ROOT, WWW, "rp/backup_auto.js"));

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const J = v => JSON.stringify(v);
const H = 3600 * 1000;
const NOW = 1765600000000;                     /* 假时钟基准：2026-12-13 前后 */
const SEED = {
  "nd_chat_b5_a": J([{ role: "user", content: "你好" }, { role: "assistant", content: "在的" }]),
  "nd_theme_v1": "dark"
};

/* ---------- 假 localStorage / 假 store（B1 采集用；同一份 Map） ---------- */
function mkStorage(seed) {
  const m = new Map(Object.entries(seed || {}));
  const writes = [];
  return {
    _m: m, _writes: writes,
    get length() { return m.size; },
    key: i => Array.from(m.keys())[i] ?? null,
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { writes.push(k); m.set(k, String(v)); },
    removeItem: k => m.delete(k),
    getSync: k => (m.has(k) ? m.get(k) : null)
  };
}
/* ---------- 假桥：内存里的 files/backups ---------- */
function mkBridge(getNow, opts) {
  opts = opts || {};
  const files = new Map();
  (opts.files || []).forEach(f => files.set(f.name, { name: f.name, size: f.size, mtime: f.mtime }));
  const calls = { write: [], del: [], list: 0 };
  const br = {
    calls, files,
    hasBridge: () => true,
    write: (name, bytes) => {
      if (opts.failWrite) return Promise.reject(Object.assign(new Error("磁盘写入失败：只读"), { code: "io" }));
      calls.write.push(name);
      const size = bytes.length;
      files.set(name, { name, size, mtime: getNow() });
      return Promise.resolve({ ok: true, name, size });
    },
    list: () => { calls.list++; return Promise.resolve(Array.from(files.values()).sort((a, b) => b.mtime - a.mtime)); },
    delete: name => {
      if (opts.failDelete) return Promise.reject(new Error("删除失败"));
      calls.del.push(name);
      files.delete(name);
      return Promise.resolve({ ok: true, name });
    },
    read: () => Promise.resolve(null)
  };
  return br;
}
/* 环境：自动开关 / 健康 / 状态 / 文件 一次性种好 */
function mkEnv(o) {
  o = o || {};
  const seed = Object.assign({}, SEED);
  if (o.auto !== undefined) seed["nd_backup_cfg"] = J({ auto: !!o.auto, safExport: false });
  const health = Object.assign({}, o.health || {});
  if (o.lastOk !== undefined) { health.lastOk = o.lastOk; health.lastOkAt = o.lastOk; }
  if (Object.keys(health).length) seed["nd_backup_health"] = J(health);
  const state = Object.assign({}, o.state || {});
  if (o.dirty !== undefined) state.dirty = o.dirty;
  if (o.lastHiddenAt !== undefined) state.lastHiddenAt = o.lastHiddenAt;
  if (Object.keys(state).length) seed["nd_backup_auto_v1"] = J(state);
  const st = mkStorage(seed);
  const br = mkBridge(() => (o.now !== undefined ? o.now : NOW), { files: o.files, failWrite: o.failWrite, failDelete: o.failDelete });
  global.RP_BACKUP_BRIDGE = br;
  return { st, br, opts: { storage: st, store: st, now: o.now !== undefined ? o.now : NOW } };
}
const healthOf = st => { try { return JSON.parse(st.getItem("nd_backup_health") || "{}"); } catch (e) { return {}; } };
const stateOf = st => { try { return JSON.parse(st.getItem("nd_backup_auto_v1") || "{}"); } catch (e) { return {}; } };

(async () => {
  /* ================= A. 纯逻辑：shouldRun ================= */
  const L = (lastOk, lastHiddenAt) => ({ lastOk, lastHiddenAt });
  t("A1 退后台：脏 + 距上次 hidden 7h -> 跑", AUTO.shouldRun(NOW, L(0, NOW - 7 * H), "hidden", true) === true);
  t("A2 退后台：6h 内不重复（5.9h）", AUTO.shouldRun(NOW, L(0, NOW - Math.round(5.9 * H)), "hidden", true) === false);
  t("A3 退后台：刚好 6h 边界放行", AUTO.shouldRun(NOW, L(0, NOW - 6 * H), "hidden", true) === true);
  t("A4 退后台：不脏不跑（哪怕隔了 10h）", AUTO.shouldRun(NOW, L(0, NOW - 10 * H), "hidden", false) === false);
  t("A5 启动：从没成功过就跑", AUTO.shouldRun(NOW, L(0, 0), "start", false) === true);
  t("A6 启动：23h 不跑", AUTO.shouldRun(NOW, L(NOW - 23 * H, 0), "start", false) === false);
  t("A7 启动：25h 跑", AUTO.shouldRun(NOW, L(NOW - 25 * H, 0), "start", false) === true);
  t("A8 关键操作：不受时间节流（刚成功过也跑）", AUTO.shouldRun(NOW, L(NOW - 1000, NOW - 1000), "critical", true) === true);
  t("A9 未知 trigger 不跑", AUTO.shouldRun(NOW, L(0, 0), "nope", true) === false);

  /* ================= B. 纯逻辑：planRetention ================= */
  const auto = (i, size) => ({ name: "fusheng-backup-2026121" + i + "-120" + i + ".fusheng.zip", size, mtime: 1000 + i });
  {
    const list = [auto(0, 10), auto(1, 10), auto(2, 10), auto(3, 10), auto(4, 10)];
    const r = AUTO.planRetention(list, 5, 200 * 1024 * 1024);
    t("B1 5 份正好，无需删", r.remove.length === 0 && r.keep.length === 5);
  }
  {
    const list = [auto(0, 10), auto(1, 10), auto(2, 10), auto(3, 10), auto(4, 10), auto(5, 10)];
    const r = AUTO.planRetention(list, 5, 200 * 1024 * 1024);
    t("B2 第 6 份：删最旧（0 号），保留 1..5", r.remove.length === 1 && r.remove[0] === auto(0).name &&
      r.keep.length === 5 && r.keep[0] === auto(5).name);
  }
  {
    const MB = 1024 * 1024;
    const list = [auto(0, 100 * MB), auto(1, 100 * MB), auto(2, 100 * MB), auto(3, 100 * MB)];
    const r = AUTO.planRetention(list, 10, 200 * MB);
    t("B3 总量超 200MB：从最旧删到 <=200MB（删 0、1）", r.remove.length === 2 &&
      r.remove.includes(auto(0).name) && r.remove.includes(auto(1).name) &&
      r.keep.length === 2 && r.keepBytes === 200 * MB);
  }
  {
    const MB = 1024 * 1024;
    const list = [auto(0, 300 * MB), auto(1, 300 * MB)];
    const r = AUTO.planRetention(list, 5, 200 * MB);
    t("B4 单份就超限：永远保留最新 1 份（全删=没有备份）", r.keep.length === 1 && r.keep[0] === auto(1).name && r.remove.length === 1);
  }
  {
    const list = [{ name: "pre-restore-20261213-1200.fusheng.zip", size: 1e9, mtime: 1 },
      { name: "fusheng-backup-20260101-0100.fusheng.zip", size: 10, mtime: 10 },
      { name: "手动备份.fusheng.zip", size: 10, mtime: 20 },
      { name: "dl_1765.zip", size: 10, mtime: 30 }];
    const r = AUTO.planRetention(list, 1, 1);
    t("B5 只删 fusheng-backup-*（pre-restore/手动/下载绝不进删除名单）",
      r.remove.length === 0 && r.keep.length === 1 && r.others.length === 3);
  }

  /* ================= C. 真跑：退后台触发 + 6h 内不重复 ================= */
  {
    const e = mkEnv({ auto: true, dirty: true, lastHiddenAt: NOW - 7 * H, lastOk: NOW - 1 * H });
    const r1 = await AUTO.run("hidden", e.opts);
    t("C1 退后台触发成功", r1.ok === true && r1.trigger === "hidden");
    t("C2 真出包并落盘（bytes>0）", r1.size > 0 && e.br.calls.write.length === 1);
    t("C3 文件名口径 fusheng-backup-YYYYMMDD-HHMM.fusheng.zip",
      /^fusheng-backup-\d{8}-\d{4}\.fusheng\.zip$/.test(r1.name) && r1.name === AUTO.nameFor(NOW));
    t("C4 成功写 health.lastOk", healthOf(e.st).lastOk === NOW && healthOf(e.st).ok === true && !healthOf(e.st).error);
    t("C5 成功后清脏 + 记 hidden 触发时间", stateOf(e.st).dirty === false && stateOf(e.st).lastHiddenAt === NOW);
    const r2 = await AUTO.run("hidden", Object.assign({}, e.opts, { now: NOW + 1 * H }));
    t("C6 6h 内第二次退后台被节流", r2.ok === false && r2.skipped === "throttled" && e.br.calls.write.length === 1);
    /* 隔 6h 并且又有新数据（脏）-> 再跑 */
    AUTO.markDirty("chat", e.opts);
    const r3 = await AUTO.run("hidden", Object.assign({}, e.opts, { now: NOW + 7 * H }));
    t("C7 隔 6h 且脏：再跑一份", r3.ok === true && e.br.calls.write.length === 2);
    /* 隔 7h 但这段没新数据（成功已清脏）-> 不跑 */
    const r4 = await AUTO.run("hidden", Object.assign({}, e.opts, { now: NOW + 14 * H, dirty: false }));
    t("C8 隔 6h 但不脏：不跑（不产出没必要的包）", r4.ok === false && r4.skipped === "throttled" && e.br.calls.write.length === 2);
  }

  /* ================= D. 真跑：保留 = 第 6 份删最旧 ================= */
  {
    const files = [0, 1, 2, 3, 4].map(i => ({ name: AUTO.nameFor(NOW - (10 - i) * 24 * H), size: 100, mtime: NOW - (10 - i) * 24 * H }));
    const e = mkEnv({ auto: true, dirty: true, lastHiddenAt: 0, lastOk: 0, files });
    const oldest = files[0].name;
    const r = await AUTO.run("hidden", e.opts);
    t("D1 第 6 份写盘成功", r.ok === true && e.br.files.size === 5);
    t("D2 删掉的是最旧那份", e.br.calls.del.length === 1 && e.br.calls.del[0] === oldest && !e.br.files.has(oldest));
    t("D3 保留 5 份且都还在", e.br.files.size === 5 && r.retention.ok === true);
  }

  /* ================= E. 真跑：总量超限删最旧 ================= */
  {
    const files = [0, 1, 2].map(i => ({ name: AUTO.nameFor(NOW - (5 - i) * 24 * H), size: 400, mtime: NOW - (5 - i) * 24 * H }));
    const e = mkEnv({ auto: true, dirty: true, lastHiddenAt: 0, files });
    const r = await AUTO.run("hidden", Object.assign({}, e.opts, { maxCount: 10, maxBytes: 1 }));
    t("E1 总量超限：只留最新 1 份（清单里剩下的都删）", r.ok === true && e.br.files.size === 1 && e.br.calls.del.length === 3);
    t("E2 留下来的就是刚写的那份", e.br.files.has(r.name));
  }

  /* ================= F. 失败：写 health 不静默 ================= */
  {
    const e = mkEnv({ auto: true, dirty: true, lastHiddenAt: 0, lastOk: NOW - 5 * H, failWrite: true });
    const r = await AUTO.run("hidden", e.opts);
    const h = healthOf(e.st);
    t("F1 写入失败：run 返回 ok:false（不抛）", r.ok === false && /磁盘写入失败/.test(r.error) && r.code === "io");
    t("F2 失败写 health.lastFail + error", h.lastFail === NOW && /磁盘写入失败/.test(h.error) && h.ok === false);
    t("F3 失败不动上次成功时间 lastOk", h.lastOk === NOW - 5 * H);
    t("F4 失败后仍是脏的（下次还有机会补）", stateOf(e.st).dirty === true && stateOf(e.st).dirtyReason === "hidden");
    t("F5 失败也会更新 lastAttemptAt", h.lastAttemptAt === NOW);
  }

  /* ================= G. 开关关：三个自动触发都不跑 ================= */
  {
    const e = mkEnv({ auto: false, dirty: true, lastHiddenAt: 0, lastOk: 0 });
    const h0 = J(healthOf(e.st));
    const r1 = await AUTO.run("hidden", e.opts);
    const r2 = await AUTO.run("start", e.opts);
    const r3 = await AUTO.markCritical("wipe", e.opts);
    t("G1 开关关：hidden 跳过", r1.ok === false && r1.skipped === "disabled");
    t("G2 开关关：start 跳过", r2.ok === false && r2.skipped === "disabled");
    t("G3 开关关：critical 也跳过", r3.ok === false && r3.skipped === "disabled");
    t("G4 开关关：零写盘 + health 没被污染", e.br.calls.write.length === 0 && J(healthOf(e.st)) === h0);
  }
  { /* 手动路径不受开关限制（B4 的立即备份自己管，B5 不拦） */
    const e = mkEnv({ auto: false, dirty: false });
    const r = await AUTO.run("manual", e.opts);
    t("G5 auto=off 但 manual 照常出包", r.ok === true && e.br.calls.write.length === 1);
  }

  /* ================= H. 启动触发（>24h） ================= */
  {
    const e = mkEnv({ auto: true, dirty: false, lastOk: NOW - 25 * H });
    const r = await AUTO.run("start", e.opts);
    t("H1 距上次成功 25h：启动补一份", r.ok === true && r.trigger === "start" && e.br.calls.write.length === 1);
    const e2 = mkEnv({ auto: true, dirty: false, lastOk: NOW - 2 * H });
    const r2 = await AUTO.run("start", e2.opts);
    t("H2 距上次成功 2h：启动不跑", r2.ok === false && r2.skipped === "throttled" && e2.br.calls.write.length === 0);
  }

  /* ================= I. markCritical：置脏 + 有界 + 清空入口被包住 ================= */
  {
    const e = mkEnv({ auto: true, dirty: false, lastOk: NOW - 1000, lastHiddenAt: NOW - 1000 });
    const env0 = AUTO.readState(e.opts);
    t("I1 进 markCritical 前是干净的", env0.dirty === false);
    let wiped = 0, wroteBeforeWipe = -1;
    const root = { __wipeAllData: function(){ wiped++; wroteBeforeWipe = e.br.calls.write.length; return "orig"; } };
    const doc = { visibilityState: "visible", hidden: false, _h: {}, addEventListener(n, f) { this._h[n] = f; } };
    const realST = global.setTimeout;
    global.setTimeout = () => 0;      /* 屏蔽 install 里 3s 的启动计时，用例不等 */
    let installed = false;
    try { installed = AUTO.install(root, doc, e.opts); } finally { global.setTimeout = realST; }
    t("I2 install 装上监听 + 包住清空入口", installed === true && typeof doc._h.visibilitychange === "function" && root.__wipeAllData.__b5Wrapped === true);
    const ret = await root.__wipeAllData({});
    t("I3 清空前先自动备份（备份完成才清）", ret === "orig" && wroteBeforeWipe === 1 && wiped === 1);
    t("I4 关键备份成功 -> 清脏", stateOf(e.st).dirty === false);
    /* 再包一次是 no-op（不会套娃跑两遍备份） */
    t("I5 patchWipe 幂等", AUTO.patchWipe(root) === false);
    /* 退后台监听真的接到 run */
    const before = e.br.calls.write.length;
    AUTO.markDirty("chat", e.opts);
    Object.assign(e.st, {});
    e.st.setItem("nd_backup_auto_v1", J(Object.assign(stateOf(e.st), { lastHiddenAt: NOW - 9 * H, dirty: true })));
    doc.visibilityState = "hidden";
    doc.hidden = true;
    doc._h.visibilitychange();
    await new Promise(r => setTimeout(r, 30));
    t("I6 visibilitychange=hidden 真的触发一份备份", e.br.calls.write.length === before + 1);
  }
  { /* 清空时备份失败：清空照样得执行（不能把用户卡死） */
    const e = mkEnv({ auto: true, dirty: true, failWrite: true });
    let wiped = 0;
    const root = { __wipeAllData: function(){ wiped++; } };
    AUTO.patchWipe(root);
    const realST = global.setTimeout;
    await root.__wipeAllData({});
    global.setTimeout = realST;
    t("I7 备份失败不阻断清空（仍执行原逻辑）", wiped === 1);
  }
  { /* 关键操作会置脏：成功备份后手动置脏 */
    const e = mkEnv({ auto: true, dirty: false });
    AUTO.markDirty("save", e.opts);
    t("I8 markDirty('save') 置脏并记来源", stateOf(e.st).dirty === true && stateOf(e.st).dirtyReason === "save");
  }

  console.log(`\nB5 自动备份：${pass} pass / ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
