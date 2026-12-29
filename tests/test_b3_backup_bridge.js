/* B3b 原生备份桥 JS 封装 (2026-12-13)
 * 验收：无桥全部 reject（code=no-bridge，文案明确）；文件名白名单本地先拒且不触原生；
 *       假桥往返（含大文件跨 base64 分块边界、ArrayBuffer 入参）；list 排序/delete 幂等；
 *       SAF 导出/导入的事件成功、取消、失败、超时（不悬挂监听）；nd-download needs_js
 *       fetch 后落盘，成功/失败提示都可见（rpToast）。
 * 零依赖：Node 24 直接 require（global.window 注入假桥 + EventTarget/CustomEvent）。 */
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = process.cwd();
const WWW = fs.existsSync(path.join(ROOT, "assets/www")) ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const tick = ms => new Promise(r => setTimeout(r, ms));
const J = v => JSON.stringify(v);
const errInfo = async fn => {
  try { await fn(); return { code: "none", msg: "" }; }
  catch (e) { return { code: e && e.code, msg: String((e && e.message) || e) }; }
};
const sameBytes = (a, b) => {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

/* ---------- 假原生桥：严格复刻 MainActivity.JsBridge 的返回约定 ---------- */
function makeEnv() {
  const files = new Map();          /* name -> Buffer（模拟 files/backups/） */
  const calls = [];                 /* 原生调用流水 */
  const mode = { export: "ok", import: "ok", writeErr: null };
  const picked = { bytes: Buffer.from("导入内容-IMPORT-备份包", "utf8") };
  const win = new EventTarget();
  const toasts = [];
  win.rpToast = msg => { toasts.push(String(msg)); };
  const dispatch = (type, detail) => win.dispatchEvent(new CustomEvent(type, { detail }));
  const badName = n => !n || n.length > 128 || n.includes("..") ||
    !/^[A-Za-z0-9._-]+$/.test(n) || !/^[A-Za-z0-9]/.test(n);
  const A = {
    ndBackupWrite(name, b64) {
      calls.push(["write", name]);
      if (badName(name)) return J({ error: "bad_name", message: "文件名不合法" });
      if (mode.writeErr) return J({ error: "io", message: mode.writeErr });
      const buf = Buffer.from(String(b64 || ""), "base64");
      files.set(name, buf);
      return J({ ok: true, name, size: buf.length });
    },
    ndBackupRead(name) {
      calls.push(["read", name]);
      if (badName(name)) return J({ error: "bad_name", message: "文件名不合法" });
      return files.has(name) ? files.get(name).toString("base64") : "";
    },
    ndBackupList() {
      calls.push(["list"]);
      return J([...files.entries()].map(([name, buf]) => ({ name, size: buf.length, mtime: 1000 + name.length })));
    },
    ndBackupDelete(name) {
      calls.push(["delete", name]);
      if (badName(name)) return J({ error: "bad_name", message: "文件名不合法" });
      files.delete(name);
      return J({ ok: true, name });
    },
    ndBackupExportSAF(name, b64) {
      calls.push(["exportSAF", name, b64]);
      if (mode.export === "throw") throw new Error("启动失败");
      if (mode.export === "silent") return;
      setTimeout(() => {
        if (mode.export === "cancel") dispatch("nd-backup-export", { error: "cancel", message: "用户取消导出" });
        else if (mode.export === "error") dispatch("nd-backup-export", { error: "io", message: "磁盘已满" });
        else dispatch("nd-backup-export", { ok: true, name, uri: "content://export/" + name, size: Buffer.from(b64, "base64").length });
      }, 5);
    },
    ndBackupImportSAF() {
      calls.push(["importSAF"]);
      if (mode.import === "throw") throw new Error("启动失败");
      if (mode.import === "silent") return;
      setTimeout(() => {
        if (mode.import === "cancel") dispatch("nd-backup-import", { error: "cancel", message: "用户取消导入" });
        else if (mode.import === "error") dispatch("nd-backup-import", { error: "io", message: "读取失败" });
        else dispatch("nd-backup-import", { ok: true, name: "imported.rpbackup", size: picked.bytes.length, base64: picked.bytes.toString("base64") });
      }, 5);
    }
  };
  win.Android = A;
  return { win, A, files, calls, mode, picked, dispatch, toasts };
}

(async function main() {
  const env = makeEnv();
  global.window = env.win;
  const B = require(path.join(ROOT, WWW, "rp", "backup_bridge.js"));

  /* ===== 0. 暴露面 ===== */
  t("暴露 Promise API", ["write", "read", "list", "delete", "exportSAF", "importSAF"]
    .every(k => typeof B[k] === "function"));
  t("有桥时 hasBridge/hasSAF 为真", B.hasBridge() === true && B.hasSAF() === true);

  /* ===== 1. 无桥：每个 API 都 reject，且错误文案明确 ===== */
  delete env.win.Android;
  for (const [label, call] of [
    ["write", () => B.write("a.bin", new Uint8Array([1]))],
    ["read", () => B.read("a.bin")],
    ["list", () => B.list()],
    ["delete", () => B["delete"]("a.bin")],
    ["exportSAF", () => B.exportSAF("a.bin", new Uint8Array([1]))],
    ["importSAF", () => B.importSAF()]
  ]) {
    const r = await errInfo(call);
    t("无桥 " + label + " reject no-bridge", r.code === "no-bridge" && /原生备份桥/.test(r.msg));
  }
  t("无桥 hasBridge=false", B.hasBridge() === false && B.hasSAF() === false);

  /* 只有核心四方法、缺 SAF 方法：SAF 单独报 no-bridge */
  env.win.Android = Object.assign({}, env.A);
  delete env.win.Android.ndBackupExportSAF;
  delete env.win.Android.ndBackupImportSAF;
  t("缺 SAF 方法时 hasBridge=true/hasSAF=false", B.hasBridge() === true && B.hasSAF() === false);
  t("缺 SAF 方法 exportSAF 仍 reject no-bridge", (await errInfo(() => B.exportSAF("a.bin", new Uint8Array([1])))).code === "no-bridge");
  env.win.Android = env.A;

  /* ===== 2. 文件名白名单：本地先拒，不触原生 ===== */
  const before = env.calls.length;
  const badNames = ["", "  ", "..", "a..b", "../a", "a/b", "a\\b", ".hidden", "-lead",
    "a b.bin", "中文.bin", "a".repeat(129), null, 42];
  for (const nm of badNames) {
    const r = await errInfo(() => B.write(nm, new Uint8Array([1])));
    t("非法名拒绝: " + JSON.stringify(nm), r.code === "bad_name");
  }
  const badRead = await errInfo(() => B.read("a/b"));
  const badDelete = await errInfo(() => B["delete"](".."));
  t("read/delete 非法名同样 bad_name", badRead.code === "bad_name" && badDelete.code === "bad_name");
  t("非法名一次原生调用都没发生", env.calls.length === before);

  /* 合法名（含点/下划线/连字符/首字母数字）放行，trim 后落盘 */
  const okNames = ["a.bin", "bk_20261213-1200.rpbackup", "A.B_c-d.zip", "9.txt", " sp.bin "];
  for (const nm of okNames) {
    const r = await errInfo(() => B.write(nm, new Uint8Array([7])));
    t("合法名通过: " + JSON.stringify(nm), r.code === "none");
  }
  /* ===== 3. 假桥往返：字节一致，跨 base64 8KB 分块边界 ===== */
  const big = new Uint8Array(0x2000 * 2 + 37);
  for (let i = 0; i < big.length; i++) big[i] = (i * 37 + 11) & 0xff;
  const wr = await B.write("roundtrip.bin", big);
  t("write 返回 ok/name/size", wr.ok === true && wr.name === "roundtrip.bin" && wr.size === big.length);
  const back = await B.read("roundtrip.bin");
  t("read 往返字节一致（20001B，跨分块）", sameBytes(back, big));
  t("read 不存在的文件返回 null", (await B.read("nope.bin")) === null);

  const ab = new Uint8Array([1, 2, 3, 250, 251, 252]).buffer;
  const wr2 = await B.write("arraybuffer.bin", ab);
  const back2 = await B.read("arraybuffer.bin");
  t("ArrayBuffer 入参往返一致", wr2.size === 6 && sameBytes(back2, new Uint8Array(ab)));

  const badArg = await errInfo(() => B.write("x.bin", "字符串不是字节"));
  t("非字节内容 reject bad_arg", badArg.code === "bad_arg");

  /* 原生错误对象（非 base64）也要指出"不是有效 base64"而非当成数据 */
  const origRead = env.A.ndBackupRead;
  env.A.ndBackupRead = () => J({ error: "io", message: "读盘失败" });
  const rerr = await errInfo(() => B.read("err.bin"));
  env.A.ndBackupRead = origRead;
  t("read 透传原生错误码", rerr.code === "io" && /读盘失败/.test(rerr.msg));
  const origList = env.A.ndBackupList;
  env.A.ndBackupList = () => J({ error: "forbidden", message: "页面未授权" });
  const lerr = await errInfo(() => B.list());
  env.A.ndBackupList = origList;
  t("list 透传原生错误码", lerr.code === "forbidden" && /未授权/.test(lerr.msg));

  /* list：只回白名单名、按 mtime 倒序 */
  const ls = await B.list();
  const names = ls.map(x => x.name);
  t("list 含已写文件", names.includes("roundtrip.bin") && names.includes("a.bin"));
  t("list 按 mtime 倒序", ls.every((x, i) => i === 0 || ls[i - 1].mtime >= x.mtime));
  t("list 项字段齐全", ls.every(x => typeof x.name === "string" && typeof x.size === "number" && typeof x.mtime === "number"));

  /* delete 幂等 */
  const d1 = await B["delete"]("roundtrip.bin");
  const d2 = await B["delete"]("roundtrip.bin");
  t("delete 成功且幂等", d1.ok === true && d2.ok === true && (await B.read("roundtrip.bin")) === null);

  /* 原生错误码透传（写失败可见） */
  env.mode.writeErr = "磁盘已满";
  const werr = await errInfo(() => B.write("fail.bin", new Uint8Array([1])));
  env.mode.writeErr = null;
  t("原生 io 错误码透传", werr.code === "io" && /磁盘已满/.test(werr.msg));

  /* 原生桥分配实际名；请求名可能已指向某个旧 rollback。 */
  const sameName = "pre-restore-shared.fusheng.zip";
  const allocated = "pre-restore-shared-other.fusheng.zip";
  const first = new Uint8Array([1, 2, 3]);
  const second = new Uint8Array([9, 8]);
  await B.write(sameName, first);
  const originalWrite = env.A.ndBackupWrite;
  env.A.ndBackupWrite = (name, b64) => originalWrite(env.files.has(name) ? allocated : name, b64);
  const wrConflict = await B.write(sameName, second);
  t("同名写入返回桥分配的实际名", wrConflict.name === allocated && wrConflict.size === second.length);
  t("同名写入后旧快照字节不变，新快照可按实际名读取", sameBytes(await B.read(sameName), first)
    && sameBytes(await B.read(allocated), second));
  env.mode.writeErr = "磁盘已满";
  const conflictError = await errInfo(() => B.write(sameName, new Uint8Array([4])));
  env.mode.writeErr = null;
  t("冲突写失败透传 io，且已有两份快照都还可读", conflictError.code === "io"
    && sameBytes(await B.read(sameName), first) && sameBytes(await B.read(allocated), second));
  env.A.ndBackupWrite = () => J({ ok: true, name: "../wrong.zip", size: 2 });
  t("写入返回的实际名也必须可安全读回", (await errInfo(() => B.write(sameName, second))).code === "bad_name");
  env.A.ndBackupWrite = originalWrite;

  /* ===== 4. base64 分块工具 ===== */
  const raw = new Uint8Array(0x2000 * 2 + 3);
  for (let i = 0; i < raw.length; i++) raw[i] = i & 0xff;
  const b64 = B._bytesToB64(raw);
  t("base64 编码 8KB 分块可逆", sameBytes(B._b64ToBytes(b64), raw));
  t("base64 解码容忍换行", sameBytes(B._b64ToBytes(b64.slice(0, 40) + "\n" + b64.slice(40)), raw));

  /* ===== 5. SAF 导出：事件 + 超时 ===== */
  const payload = new Uint8Array([9, 8, 7, 6, 5]);
  const ex = await B.exportSAF("out.rpbackup", payload);
  const exCall = env.calls.filter(c => c[0] === "exportSAF").pop();
  t("exportSAF 成功事件 resolve uri/size", ex.ok === true && ex.uri === "content://export/out.rpbackup" && ex.size === 5);
  t("exportSAF 传给原生的 base64 与内容一致", sameBytes(Buffer.from(exCall[2], "base64"), Buffer.from(payload)));

  env.mode.export = "cancel";
  const exc = await errInfo(() => B.exportSAF("out2.rpbackup", payload));
  t("exportSAF 取消 reject cancel", exc.code === "cancel" && /取消/.test(exc.msg));

  env.mode.export = "error";
  const exe = await errInfo(() => B.exportSAF("out3.rpbackup", payload));
  t("exportSAF 写入失败 reject io", exe.code === "io" && /磁盘已满/.test(exe.msg));

  env.mode.export = "throw";
  const ext = await errInfo(() => B.exportSAF("out4.rpbackup", payload));
  t("exportSAF 原生启动异常 reject bridge", ext.code === "bridge" && /启动系统导出失败/.test(ext.msg));

  env.mode.export = "silent";
  const t0 = Date.now();
  const exto = await errInfo(() => B.exportSAF("out5.rpbackup", payload, { timeoutMs: 40 }));
  const elapsed = Date.now() - t0;
  t("exportSAF 无事件时 40ms 超时", exto.code === "timeout" && /超时/.test(exto.msg) && elapsed >= 30 && elapsed < 2000);
  env.mode.export = "ok";
  t("超时后队列未被卡死（下一单仍可跑）", (await errInfo(() => B.exportSAF("out6.rpbackup", payload))).code === "none");

  /* 超时后 listener 已摘除：迟到的旧事件不会影响后续调用 */
  env.mode.export = "silent";
  const late = errInfo(() => B.exportSAF("out7.rpbackup", payload, { timeoutMs: 30 }));
  await late;
  env.mode.export = "ok";
  env.dispatch("nd-backup-export", { ok: true, name: "ghost", uri: "content://ghost", size: 1 });
  const afterGhost = await B.exportSAF("out8.rpbackup", payload);
  t("迟到事件不串到下一单", afterGhost.uri === "content://export/out8.rpbackup");

  /* 导出非法名不进原生 */
  const exBadBefore = env.calls.length;
  const exBad = await errInfo(() => B.exportSAF("../evil.rpbackup", payload));
  t("exportSAF 非法名 bad_name 且未调原生", exBad.code === "bad_name" && env.calls.length === exBadBefore);

  /* ===== 6. SAF 导入 ===== */
  const imp = await B.importSAF();
  t("importSAF 成功事件 resolve bytes/name/size",
    imp.name === "imported.rpbackup" && imp.size === env.picked.bytes.length && sameBytes(imp.bytes, env.picked.bytes));
  t("importSAF 同时返回 base64 原文", typeof imp.base64 === "string" && sameBytes(Buffer.from(imp.base64, "base64"), env.picked.bytes));

  env.mode.import = "cancel";
  t("importSAF 取消 reject cancel", (await errInfo(() => B.importSAF())).code === "cancel");
  env.mode.import = "error";
  t("importSAF 失败 reject io", (await errInfo(() => B.importSAF())).code === "io");
  env.mode.import = "throw";
  t("importSAF 启动异常 reject bridge", (await errInfo(() => B.importSAF())).code === "bridge");
  env.mode.import = "silent";
  t("importSAF 无事件时超时", (await errInfo(() => B.importSAF({ timeoutMs: 40 }))).code === "timeout");
  env.mode.import = "ok";

  /* ===== 7. nd-download needs_js：fetch -> 落盘；失败提示可见 ===== */
  const dlBytes = new Uint8Array([1, 3, 5, 7, 9, 11]);
  env.win.fetch = url => Promise.resolve({
    ok: true, status: 200,
    arrayBuffer: () => Promise.resolve(dlBytes.buffer.slice(0))
  });
  const dl = await B.handleDownload({ reason: "needs_js", url: "https://example.com/a/备份 图.bin", name: "备份 图.bin" });
  t("needs_js 下载落盘成功", !!dl && dl.ok === true && env.files.has(dl.name));
  t("下载文件名通过白名单且不早于 dl_ 前缀", B._checkName(dl.name) === dl.name && /^dl_\d+_/.test(dl.name));
  t("下载内容与 fetch 字节一致", sameBytes(env.files.get(dl.name), dlBytes));

  /* 事件自动接线（不直接调 handleDownload） */
  const dlCount = env.files.size;
  env.dispatch("nd-download", { reason: "needs_js", url: "https://example.com/x.bin", name: "x.bin" });
  await tick(30);
  t("nd-download 事件自动处理", env.files.size === dlCount + 1);

  /* 失败可见 1：fetch 失败 */
  env.toasts.length = 0;
  env.win.fetch = () => Promise.reject(new Error("网络断了"));
  t("下载 fetch 失败返回 null", (await B.handleDownload({ reason: "needs_js", url: "https://example.com/f.bin" })) === null);
  t("下载 fetch 失败有可见提示", env.toasts.some(x => /下载保存失败/.test(x)));

  /* 失败可见 2：写盘失败（原生 io） */
  env.toasts.length = 0;
  env.win.fetch = () => Promise.resolve({ ok: true, status: 200, arrayBuffer: () => Promise.resolve(dlBytes.buffer.slice(0)) });
  env.mode.writeErr = "磁盘已满";
  t("下载写盘失败返回 null", (await B.handleDownload({ reason: "needs_js", url: "https://example.com/w.bin" })) === null);
  t("下载写盘失败有可见提示", env.toasts.some(x => /下载保存失败/.test(x) && /磁盘已满/.test(x)));
  env.mode.writeErr = null;

  /* 非 needs_js 不理会 */
  env.toasts.length = 0;
  const skipCount = env.files.size;
  t("非 needs_js 事件忽略", (await B.handleDownload({ reason: "native", url: "https://example.com/n.bin" })) === null && env.files.size === skipCount);

  /* 文件名净化：路径穿越/非法字符/超长 */
  const s1 = B.sanitizeName("../../etc/passwd");
  t("sanitizeName 去穿越", !s1.includes("..") && !s1.includes("/") && /^[A-Za-z0-9]/.test(s1));
  const s2 = B.sanitizeName("a b/中文?.bin");
  t("sanitizeName 只留白名单字符", /^[A-Za-z0-9._-]+$/.test(s2));
  const s3 = B.sanitizeName("x".repeat(200) + ".bin", 40);
  t("sanitizeName 按上限截断且保留扩展名", s3.length <= 40 && /\.bin$/.test(s3));

  console.log(`${pass} pass / ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => {
  console.error("UNCAUGHT:", e && e.stack || e);
  process.exit(1);
});
