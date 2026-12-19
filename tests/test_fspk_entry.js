/* M5 剧本包 Android 入口回归（剧本包传播 MVP）
 * 覆盖：拉取式 pending 包分块拼装（info → chunk* → clear）、长度/超限/错误码处理、
 *       文件入口 importFile/importBytes 走 M4 parsePack、书库入口条（data-* 无 onclick）、
 *       Android 侧静态断言：VIEW/SEND intent-filter、mimeType、pathPattern、singleTop、
 *       onNewIntent/冷启动读取、fspkPendingInfo/Chunk/Clear、20MB 限额、脚本加载顺序。
 * 零依赖：不装 Android SDK，Java/XML 只做源码级断言（真机验收项见阶段报告）。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const M = require("../www/js/fspk_manifest.js");
const E = require("../www/js/fspk_export.js");
const ENTRY = require("../www/js/fspk_entry.js");

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const eq = (n, a, b) => t(n + " (got " + JSON.stringify(a) + ")", JSON.stringify(a) === JSON.stringify(b));
const ROOT = path.resolve(__dirname, "..");
const read = p => fs.readFileSync(path.join(ROOT, p), "utf8");

const b64 = u8 => Buffer.from(u8).toString("base64");

/* ── 1. pending 拉取：info → chunk* → clear ── */
function fakeBridge(parts, info, opts){
  opts = opts || {};
  const calls = { chunk: [], clear: 0 };
  return {
    calls,
    bridge: {
      fspkPendingInfo: () => (typeof info === "function" ? info() : (info === "" ? "" : JSON.stringify(info))),
      fspkPendingChunk: seq => {
        calls.chunk.push(seq);
        if (opts.override) return opts.override(seq, parts);
        return seq < parts.length ? b64(parts[seq]) : null;
      },
      fspkPendingClear: () => { calls.clear++; }
    }
  };
}

(async () => {
  const total = 768 * 1024 * 2 + 12345;
  const payload = new Uint8Array(total);
  for (let i = 0; i < total; i++) payload[i] = (i * 17 + 3) & 0xFF;
  const parts = [
    payload.subarray(0, 768 * 1024),
    payload.subarray(768 * 1024, 768 * 1024 * 2),
    payload.subarray(768 * 1024 * 2)
  ];
  const f1 = fakeBridge(parts, { name: "ava.qinganlu.fusheng.zip", size: total });
  const got = await ENTRY.pullPendingPack(f1.bridge);
  eq("pending 文件名", got.name, "ava.qinganlu.fusheng.zip");
  eq("pending 字节数", got.bytes.length, total);
  t("pending 拼回内容一致", Buffer.compare(Buffer.from(got.bytes), Buffer.from(payload)) === 0);
  eq("按顺序拉块，末尾多探一次取 null", f1.calls.chunk, [0, 1, 2, 3]);
  eq("拉完清理一次", f1.calls.clear, 1);

  /* 无待导入包 */
  const f2 = fakeBridge([], "");
  eq("没有 pending 返回 null", await ENTRY.pullPendingPack(f2.bridge), null);
  eq("无 pending 不调 chunk", f2.calls.chunk.length, 0);
  eq("无 pending 不调 clear", f2.calls.clear, 0);

  /* 无桥 → null（浏览器环境） */
  eq("无桥返回 null", await ENTRY.pullPendingPack(null), null);
  eq("桥缺 fspkPendingInfo → null", await ENTRY.pullPendingPack({}), null);

  /* 分块长度与声明不符 → 拒 + 清理 */
  const f3 = fakeBridge([payload.subarray(0, 100)], { name: "x", size: 1000 });
  let e3 = null;
  try { await ENTRY.pullPendingPack(f3.bridge); } catch (e) { e3 = e; }
  t("长度不符被拒", !!e3 && e3.code === "E_PENDING_SIZE");
  eq("长度不符仍清理", f3.calls.clear, 1);

  /* 单块累计超过声明 → 节流拒 */
  const f4 = fakeBridge([payload.subarray(0, 500), payload.subarray(500, 2000)], { name: "x", size: 1000 });
  let e4 = null;
  try { await ENTRY.pullPendingPack(f4.bridge); } catch (e) { e4 = e; }
  t("累计超过声明被拒", !!e4 && e4.code === "E_PENDING_SIZE");

  /* 原生报 too_large → 中文提示 + 清理 */
  const f5 = fakeBridge([], { error: "too_large" });
  let e5 = null;
  try { await ENTRY.pullPendingPack(f5.bridge); } catch (e) { e5 = e; }
  t("too_large 报错", !!e5 && /20MB/.test(e5.message));
  eq("too_large 清理暂存", f5.calls.clear, 1);

  /* 声明大小超 20MB → 拒 + 清理 */
  const f6 = fakeBridge([], { name: "x", size: M.LIMITS.PACK_BYTES + 1 });
  let e6 = null;
  try { await ENTRY.pullPendingPack(f6.bridge); } catch (e) { e6 = e; }
  t("声明超 20MB 被拒", !!e6 && e6.code === "E_PENDING_SIZE");
  eq("声明超 20MB 仍清理", f6.calls.clear, 1);

  /* P1：info 抛错 / 坏 JSON / 非对象 JSON / 非整数或字符串 size → 拒 + 清理且不拉块 */
  const fInfoThrow = fakeBridge([], () => { throw new Error("info boom"); });
  let eInfoThrow = null;
  try { await ENTRY.pullPendingPack(fInfoThrow.bridge); } catch (e) { eInfoThrow = e; }
  t("info 抛错被拒", !!eInfoThrow && eInfoThrow.code === "E_PENDING_INFO");
  eq("info 抛错仍清理", fInfoThrow.calls.clear, 1);

  const fBadJson = fakeBridge([], () => "{bad-json");
  let eBadJson = null;
  try { await ENTRY.pullPendingPack(fBadJson.bridge); } catch (e) { eBadJson = e; }
  t("坏 JSON 被拒", !!eBadJson && eBadJson.code === "E_PENDING_INFO");
  eq("坏 JSON 仍清理", fBadJson.calls.clear, 1);

  const fNullJson = fakeBridge([], () => "null");
  let eNullJson = null;
  try { await ENTRY.pullPendingPack(fNullJson.bridge); } catch (e) { eNullJson = e; }
  t("非对象 JSON(null) 被拒为 E_PENDING_INFO", !!eNullJson && eNullJson.code === "E_PENDING_INFO");
  eq("非对象 JSON 仍清理", fNullJson.calls.clear, 1);

  const fArrJson = fakeBridge([], () => "[]");
  let eArrJson = null;
  try { await ENTRY.pullPendingPack(fArrJson.bridge); } catch (e) { eArrJson = e; }
  t("数组 JSON 被拒为 E_PENDING_INFO", !!eArrJson && eArrJson.code === "E_PENDING_INFO");
  eq("数组 JSON 仍清理", fArrJson.calls.clear, 1);

  const fStrSize = fakeBridge([payload.subarray(0, 100)], { name: "x", size: "100" });
  let eStrSize = null;
  try { await ENTRY.pullPendingPack(fStrSize.bridge); } catch (e) { eStrSize = e; }
  t("字符串 size 被拒", !!eStrSize && eStrSize.code === "E_PENDING_SIZE");
  eq("字符串 size 不拉块", fStrSize.calls.chunk.length, 0);
  eq("字符串 size 仍清理", fStrSize.calls.clear, 1);

  const fFloatSize = fakeBridge([payload.subarray(0, 10)], { name: "x", size: 10.5 });
  let eFloatSize = null;
  try { await ENTRY.pullPendingPack(fFloatSize.bridge); } catch (e) { eFloatSize = e; }
  t("小数 size 被拒", !!eFloatSize && eFloatSize.code === "E_PENDING_SIZE");
  eq("小数 size 不拉块", fFloatSize.calls.chunk.length, 0);
  eq("小数 size 仍清理", fFloatSize.calls.clear, 1);

  /* chunk 抛错 → 清理 */
  const f7 = fakeBridge(parts, { name: "x", size: total }, { override: () => { throw new Error("桥坏了"); } });
  let e7 = null;
  try { await ENTRY.pullPendingPack(f7.bridge); } catch (e) { e7 = e; }
  t("分块抛错被拒", !!e7 && e7.code === "E_PENDING_CHUNK");
  eq("分块抛错仍清理", f7.calls.clear, 1);

  /* P2：base64ToBytes(null/undefined) 不解出垃圾字节；空解码/非字符串分块不死循环；浏览器 atob 抛错不泄漏 */
  eq("base64ToBytes(null) 返回 0 字节", ENTRY.base64ToBytes(null).length, 0);
  eq("base64ToBytes(undefined) 返回 0 字节", ENTRY.base64ToBytes(undefined).length, 0);

  const fZeroChunk = fakeBridge([], { name: "x", size: 10 }, {
    override: seq => {
      if (seq >= 5) throw new Error("GUARD_INFINITE_LOOP");
      return "===";
    }
  });
  let eZero = null;
  try { await ENTRY.pullPendingPack(fZeroChunk.bridge); } catch (e) { eZero = e; }
  t("空解码分块立即拒为 E_PENDING_CHUNK（不死循环）", !!eZero && eZero.code === "E_PENDING_CHUNK" && !/GUARD_INFINITE_LOOP/.test(eZero.message));
  eq("空解码分块首块即停", fZeroChunk.calls.chunk.length, 1);
  eq("空解码分块仍清理", fZeroChunk.calls.clear, 1);

  const fNonStr = fakeBridge([], { name: "x", size: 10 }, { override: () => 12345 });
  let eNonStr = null;
  try { await ENTRY.pullPendingPack(fNonStr.bridge); } catch (e) { eNonStr = e; }
  t("非字符串分块拒为 E_PENDING_CHUNK", !!eNonStr && eNonStr.code === "E_PENDING_CHUNK");
  eq("非字符串分块仍清理", fNonStr.calls.clear, 1);

  {
    /* 浏览器侧无 Buffer、atob 遇到坏 base64 会同步抛 DOMException */
    const sb = {
      window: null,
      Uint8Array, Error, Promise, JSON, String, Number, Math, Array, Object, isFinite,
      atob: s => {
        if (s.length % 4 === 1) throw new Error("InvalidCharacterError");
        return Buffer.from(s, "base64").toString("binary");
      },
      console
    };
    sb.window = sb;
    sb.FSPK_MANIFEST = M;
    sb.FSPK_IMPORT = require("../www/js/fspk_import.js");
    vm.runInNewContext(read("www/js/fspk_entry.js"), sb);
    const fBadB64 = fakeBridge([], { name: "x", size: 10 }, { override: () => "A" });
    let syncThrew = false, eBadB64 = null, retP = null;
    try { retP = sb.FSPK_ENTRY.pullPendingPack(fBadB64.bridge); }
    catch (e) { syncThrew = true; eBadB64 = e; }
    t("浏览器 atob 坏分块不直接同步抛出", !syncThrew);
    if (retP && typeof retP.then === "function") {
      try { await retP; } catch (e) { eBadB64 = e; }
    }
    t("浏览器 atob 坏分块返回 rejected E_PENDING_CHUNK", !syncThrew && !!eBadB64 && eBadB64.code === "E_PENDING_CHUNK");
    eq("浏览器 atob 坏分块仍清理暂存", fBadB64.calls.clear, 1);
  }

  /* ── 2. 文件入口 → parsePack（复用 M2 导出包） ── */
  const book = {
    run: { run_id: "qinganlu", novel: "清安录", characters: ["凌安"], openings: {}, foreshadowing: [] },
    cards: [{ name: "凌安", fields: { core_identity: "修仙者" } }],
    worldcard: null, plot: {}, images: []
  };
  const pack = await E.buildPack(book, { authorName: "ava", now: "2026-12-13T00:00:00Z" });
  const res = await ENTRY.importBytes(pack.bytes, { fileName: pack.fileName });
  eq("importBytes→manifest.title", res.manifest.title, pack.manifest.title);
  eq("importBytes 记录来源文件名", res.fileName, pack.fileName);
  eq("importBytes files Map 完整", res.files.size, pack.manifest.files.length);

  const fakeFile = { name: pack.fileName, size: pack.bytes.length,
                     arrayBuffer: () => Promise.resolve(pack.bytes.buffer.slice(pack.bytes.byteOffset, pack.bytes.byteOffset + pack.bytes.byteLength)) };
  const res2 = await ENTRY.importFile(fakeFile);
  eq("importFile→manifest.id", res2.manifest.id, pack.manifest.id);

  let e8 = null;
  try { await ENTRY.importFile({ name: "big.zip", size: M.LIMITS.PACK_BYTES + 1, arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)) }); }
  catch (e) { e8 = e; }
  t("超大文件在读取前被拒", !!e8 && e8.code === "E_PACK_TOO_LARGE");

  /* P3：importFile 缺 arrayBuffer / 同步抛错 / FileReader 兜底 / 空缓冲 / 虚报 file.size */
  {
    let syncThrew = false, errNoAb = null, p = null;
    try { p = ENTRY.importFile({ name: "no_ab.zip", size: 10 }); }
    catch (e) { syncThrew = true; errNoAb = e; }
    t("缺 arrayBuffer 不直接同步抛出", !syncThrew);
    if (p && typeof p.then === "function") {
      try { await p; } catch (e) { errNoAb = e; }
    }
    t("缺 arrayBuffer 且无 FileReader 返回 rejected E_READ_FILE", !syncThrew && !!errNoAb && errNoAb.code === "E_READ_FILE");
  }
  {
    let syncThrew = false, errSync = null, p = null;
    try { p = ENTRY.importFile({ name: "boom.zip", size: 10, arrayBuffer: () => { throw new Error("sync boom"); } }); }
    catch (e) { syncThrew = true; errSync = e; }
    t("arrayBuffer 同步抛错不直接同步抛出", !syncThrew);
    if (p && typeof p.then === "function") {
      try { await p; } catch (e) { errSync = e; }
    }
    t("arrayBuffer 同步抛错转为 rejected Promise", !syncThrew && !!errSync && /sync boom/.test(errSync.message));
  }
  {
    let errNullAb = null;
    try { await ENTRY.importFile({ name: "null.zip", size: 10, arrayBuffer: () => Promise.resolve(null) }); }
    catch (e) { errNullAb = e; }
    t("arrayBuffer 返回 null 拒为 E_READ_FILE", !!errNullAb && errNullAb.code === "E_READ_FILE");
  }
  {
    let errSpoof = null;
    const huge = new ArrayBuffer(M.LIMITS.PACK_BYTES + 1);
    try { await ENTRY.importFile({ name: "spoof.bin", size: 10, arrayBuffer: () => Promise.resolve(huge) }); }
    catch (e) { errSpoof = e; }
    t("虚报 file.size 但实际超 20MB 拒为 E_PACK_TOO_LARGE", !!errSpoof && errSpoof.code === "E_PACK_TOO_LARGE");
  }
  {
    /* FileReader 兜底（旧版 Android WebView 无 File.prototype.arrayBuffer） */
    const packAb = pack.bytes.buffer.slice(pack.bytes.byteOffset, pack.bytes.byteOffset + pack.bytes.byteLength);
    function FakeFileReader() { this.result = null; this.onload = null; this.onerror = null; }
    FakeFileReader.prototype.readAsArrayBuffer = function() {
      this.result = packAb;
      if (this.onload) this.onload();
    };
    const sb = {
      window: null,
      Uint8Array, ArrayBuffer, Error, Promise, JSON, String, Number, Math, Array, Object, isFinite,
      FileReader: FakeFileReader,
      console
    };
    sb.window = sb;
    sb.FSPK_MANIFEST = M;
    sb.FSPK_IMPORT = require("../www/js/fspk_import.js");
    vm.runInNewContext(read("www/js/fspk_entry.js"), sb);
    let frRes = null, frErr = null;
    try { frRes = await sb.FSPK_ENTRY.importFile({ name: pack.fileName, size: pack.bytes.length }); }
    catch (e) { frErr = e; }
    t("缺 arrayBuffer 时走 FileReader 兜底成功解析", !frErr && !!frRes && frRes.manifest && frRes.manifest.id === pack.manifest.id);

    /* FileReader onerror / onabort 均应 reject E_READ_FILE（不得永久挂起） */
    function ErrorFileReader() { this.onload = null; this.onerror = null; this.onabort = null; }
    ErrorFileReader.prototype.readAsArrayBuffer = function() { if (this.onerror) this.onerror(); };
    sb.FileReader = ErrorFileReader;
    let frOnErr = null;
    try { await sb.FSPK_ENTRY.importFile({ name: "err.zip", size: 10 }); }
    catch (e) { frOnErr = e; }
    t("FileReader onerror 拒为 E_READ_FILE", !!frOnErr && frOnErr.code === "E_READ_FILE");

    function AbortFileReader() { this.onload = null; this.onerror = null; this.onabort = null; }
    AbortFileReader.prototype.readAsArrayBuffer = function() { if (this.onabort) this.onabort(); };
    sb.FileReader = AbortFileReader;
    let frAbort = null, frAbortTimedOut = false;
    try {
      await Promise.race([
        sb.FSPK_ENTRY.importFile({ name: "abort.zip", size: 10 }),
        new Promise((_, rej) => setTimeout(() => { frAbortTimedOut = true; rej(new Error("TIMEOUT")); }, 50))
      ]);
    } catch (e) { frAbort = e; }
    t("FileReader onabort 立即拒为 E_READ_FILE（不挂起）", !frAbortTimedOut && !!frAbort && frAbort.code === "E_READ_FILE");
  }

  let e9 = null;
  try { await ENTRY.importBytes(new TextEncoder().encode("not a pack"), {}); } catch (e) { e9 = e; }
  t("非包字节被 parsePack 拒", !!e9 && e9.code === "E_NOT_FSPK");

  /* P4：并发导入竞态（早发起晚完成不得覆盖新预览卡 / 旧失败不得弹错 toast）+ window.toast 兜底 */
  {
    const shown = [];
    const toasts = [];
    const warns = [];
    const resolvers = {};
    const mockImport = {
      parsePack: bytes => new Promise((res, rej) => {
        const key = String.fromCharCode(bytes[0]);
        resolvers[key] = { res, rej };
      })
    };
    const win = {
      FSPK_MANIFEST: M,
      FSPK_IMPORT: mockImport,
      showFspkPreview: (res) => { shown.push(res.manifest.title); return res; },
      toast: msg => { toasts.push(msg); }
    };
    const sb = {
      window: win,
      Uint8Array, ArrayBuffer, Buffer, Error, Promise, JSON, String, Number, Math, Array, Object, isFinite,
      console: { warn: m => warns.push(m), log: () => {} }
    };
    vm.runInNewContext(read("www/js/fspk_entry.js"), sb);
    const E_SB = win.FSPK_ENTRY;

    /* 1) importBytes 并发：A 先发起、B 后发起且先完成，A 晚完成不得覆盖预览卡 */
    const pA = E_SB.importBytes(new Uint8Array([65]), { fileName: "a.zip" });
    const pB = E_SB.importBytes(new Uint8Array([66]), { fileName: "b.zip" });
    resolvers.B.res({ manifest: { title: "PackB" } });
    await pB;
    resolvers.A.res({ manifest: { title: "PackA" } });
    const resA = await pA;
    eq("过期 importBytes 不覆盖新预览卡", shown, ["PackB"]);
    eq("过期 importBytes 仍返回解析结果", resA.manifest.title, "PackA");

    /* 2) 空 pending 探查不得使进行中的 importBytes 失效 */
    shown.length = 0;
    const pC = E_SB.importBytes(new Uint8Array([67]), { fileName: "c.zip" });
    const emptyRes = await E_SB.handlePendingPack(fakeBridge([], "").bridge);
    eq("空 pending 返回 null", emptyRes, null);
    resolvers.C.res({ manifest: { title: "PackC" } });
    await pC;
    eq("空 pending 不打断进行中的预览", shown, ["PackC"]);

    /* 3) importFile 慢 arrayBuffer 竞态：fileA 的 arrayBuffer 晚于 fileB 完成，不得覆盖 B 预览 */
    shown.length = 0;
    let resolveAbA;
    const fileA = { name: "a.zip", size: 1, arrayBuffer: () => new Promise(r => { resolveAbA = r; }) };
    const fileB = { name: "b.zip", size: 1, arrayBuffer: () => Promise.resolve(new Uint8Array([68]).buffer) };
    const pfA = E_SB.importFile(fileA);
    const pfB = E_SB.importFile(fileB);
    await Promise.resolve();
    await Promise.resolve();
    resolvers.D.res({ manifest: { title: "FileB" } });
    await pfB;
    resolveAbA(new Uint8Array([69]).buffer);
    await Promise.resolve();
    await Promise.resolve();
    if (resolvers.E) resolvers.E.res({ manifest: { title: "FileA" } });
    await pfA;
    eq("过期 importFile 不覆盖新预览卡", shown, ["FileB"]);

    /* 4) 过期导入迟到的失败不得弹误导性错误 toast */
    toasts.length = 0;
    warns.length = 0;
    const pOldFail = E_SB.handlePendingPack(fakeBridge([new Uint8Array([71])], { name: "g.zip", size: 1 }).bridge);
    await Promise.resolve();
    const pNewOk = E_SB.importBytes(new Uint8Array([72]), { fileName: "h.zip" });
    resolvers.H.res({ manifest: { title: "PackH" } });
    await pNewOk;
    resolvers.G.rej(new Error("old boom"));
    await pOldFail;
    eq("过期 pending 迟到失败不弹错误 toast 也不告警", toasts.length + warns.length, 0);

    /* 5) window.toast 兜底（无全局裸名 toast 时也能通过 window.toast 提示） */
    toasts.length = 0;
    await E_SB.handlePendingPack(fakeBridge([], { error: "too_large" }).bridge);
    t("reportError 兜底调用 window.toast", toasts.length === 1 && /20MB/.test(toasts[0]));

    toasts.length = 0;
    win.showFspkPreview = null;
    const pF = E_SB.importBytes(new Uint8Array([70]), { fileName: "f.zip" });
    resolvers.F.res({ manifest: { title: "PackF" } });
    await pF;
    t("importBytes 无预览卡时兜底调用 window.toast", toasts.length === 1 && /PackF/.test(toasts[0]));
  }

  /* P5：installImportDelegation 失败回滚不卡死、不泄漏监听；事件/DOM 缺方法和 el.value 抛错防御 */
  {
    /* 1) doc 缺 addEventListener：返回 false 且不写 __fspkImportBound */
    const badDoc = {};
    let badThrew = false, badRet = null;
    try { badRet = ENTRY.installImportDelegation(badDoc); } catch (e) { badThrew = true; }
    t("doc 缺 addEventListener 不抛错", !badThrew);
    eq("doc 缺 addEventListener 返回 false", badRet, false);
    t("doc 缺 addEventListener 不置 __fspkImportBound", !badDoc.__fspkImportBound);

    /* 2) 第二次 addEventListener(change) 抛错时回滚 click 监听且不卡死 __fspkImportBound */
    const listeners = [];
    let failChangeOnce = true;
    const flakyDoc = {
      addEventListener(type, fn, cap) {
        if (type === "change" && failChangeOnce) {
          failChangeOnce = false;
          throw new Error("change bind failed");
        }
        listeners.push({ type, fn, cap });
      },
      removeEventListener(type, fn, cap) {
        const idx = listeners.findIndex(x => x.type === type && x.fn === fn && x.cap === cap);
        if (idx >= 0) listeners.splice(idx, 1);
      },
      getElementById() { return null; }
    };
    let flakyThrew = false;
    try { ENTRY.installImportDelegation(flakyDoc); } catch (e) { flakyThrew = true; }
    t("change 绑定抛错向上传播", flakyThrew);
    eq("change 绑定失败回滚已注册的 click 监听", listeners.length, 0);
    t("change 绑定失败不卡死 __fspkImportBound", !flakyDoc.__fspkImportBound);
    eq("回滚后重试绑定返回 true", ENTRY.installImportDelegation(flakyDoc), true);
    eq("重试绑定后恰好挂 click+change 两个监听", listeners.length, 2);
    eq("重复调用幂等返回 false", ENTRY.installImportDelegation(flakyDoc), false);

    /* 3) click/change 句柄对空事件、缺 preventDefault/stopPropagation、缺 inp.click、el.value setter 抛错防御 */
    const lGuard = [];
    const guardDoc = {
      addEventListener(type, fn) { lGuard.push({ type, fn }); },
      getElementById() { return null; }
    };
    ENTRY.installImportDelegation(guardDoc);
    const clickFn = lGuard.find(x => x.type === "click").fn;
    const changeFn = lGuard.find(x => x.type === "change").fn;
    let guardThrew = false;
    try {
      clickFn(null);
      changeFn(null);
      const btn = { getAttribute: k => (k === "data-fspk-import" ? "pick" : null), parentNode: guardDoc };
      clickFn({ target: btn });
    } catch (e) { guardThrew = true; }
    t("click/change 缺事件方法或空事件不崩溃", !guardThrew);

    /* 4) change 时 el.value="" 抛错不得吞掉文件导入 */
    const imported = [];
    const win2 = {
      FSPK_MANIFEST: M,
      FSPK_IMPORT: { parsePack: async () => ({ manifest: { title: "ValThrow" } }) },
      showFspkPreview: res => { imported.push(res.manifest.title); return res; },
      toast: () => {}
    };
    const sb2 = {
      window: win2,
      Uint8Array, ArrayBuffer, Error, Promise, JSON, String, Number, Math, Array, Object, isFinite,
      console
    };
    vm.runInNewContext(read("www/js/fspk_entry.js"), sb2);
    const l2 = [];
    const doc2 = {
      addEventListener(type, fn) { l2.push({ type, fn }); },
      removeEventListener() {},
      getElementById: () => ({ click: "not-a-fn" })
    };
    win2.FSPK_ENTRY.installImportDelegation(doc2);
    const click2 = l2.find(x => x.type === "click").fn;
    const change2 = l2.find(x => x.type === "change").fn;
    let inpNonFnThrew = false;
    try {
      const btn2 = { getAttribute: k => (k === "data-fspk-import" ? "pick" : null), parentNode: doc2 };
      click2({ target: btn2, preventDefault() {}, stopPropagation() {} });
    } catch (e) { inpNonFnThrew = true; }
    t("inp.click 非函数时不崩溃", !inpNonFnThrew);

    const throwingInput = {
      id: "fspk_file",
      files: [{ name: "t.zip", size: 4, arrayBuffer: () => Promise.resolve(new Uint8Array([1, 2, 3, 4]).buffer) }],
      set value(_) { throw new Error("readonly value"); }
    };
    let valThrew = false;
    try { change2({ target: throwingInput }); } catch (e) { valThrew = true; }
    await new Promise(r => setTimeout(r, 10));
    t("el.value 抛错时不崩溃", !valThrew);
    eq("el.value 抛错不吞掉文件导入", imported, ["ValThrow"]);
  }

  /* P6：PF-6 懒加载顺序竞态（fspk_entry 先于 fspk_preview 加载时不抢先清空原生暂存丢预览卡）+ __onFspkPending 返回 Promise */
  {
    let resolveGroup;
    let ready = false;
    const groupPromise = new Promise(r => { resolveGroup = r; });
    const shown = [];
    const toasts = [];
    let pending = { name: "lazy.fusheng.zip", bytes: new Uint8Array([90]) };
    const bridgeCalls = { info: 0, chunk: 0, clear: 0 };
    const androidBridge = {
      fspkPendingInfo() {
        bridgeCalls.info++;
        return pending ? JSON.stringify({ name: pending.name, size: pending.bytes.length }) : "";
      },
      fspkPendingChunk(seq) {
        bridgeCalls.chunk++;
        return (pending && seq === 0) ? b64(pending.bytes) : null;
      },
      fspkPendingClear() {
        bridgeCalls.clear++;
        pending = null;
      }
    };
    const win = {
      FSPK_MANIFEST: M,
      FSPK_IMPORT: { parsePack: async () => ({ manifest: { title: "LazyPack" } }) },
      Android: androidBridge,
      RP_LAZY: {
        groupReady: name => name === "fspk" && ready,
        ensureGroup: name => (name === "fspk" ? groupPromise : Promise.resolve())
      },
      toast: msg => { toasts.push(msg); }
    };
    const fakeDoc = { addEventListener() {}, removeEventListener() {}, getElementById() { return null; } };
    const sb = {
      window: win,
      document: fakeDoc,
      Uint8Array, ArrayBuffer, Buffer, Error, Promise, JSON, String, Number, Math, Array, Object, isFinite,
      console
    };
    vm.runInNewContext(read("www/js/fspk_entry.js"), sb);
    await new Promise(r => setTimeout(r, 10));
    eq("fspk_preview 尚未加载时不抢先清空原生暂存", bridgeCalls.clear, 0);
    eq("fspk_preview 尚未加载时不落入待接入兜底 toast", toasts.length, 0);

    /* 模拟 fspk_preview.js 随后加载完成，整个 fspk 组就绪 */
    win.showFspkPreview = res => { shown.push(res.manifest.title); return res; };
    ready = true;
    resolveGroup();
    await new Promise(r => setTimeout(r, 20));
    eq("组就绪后拉取并清理原生暂存一次", bridgeCalls.clear, 1);
    eq("组就绪后正常渲染预览卡", shown, ["LazyPack"]);
    eq("组就绪后未弹待接入兜底 toast", toasts.length, 0);

    /* 热启动再触发 __onFspkPending：应返回 Promise 且解析出新包 */
    pending = { name: "hot.fusheng.zip", bytes: new Uint8Array([91]) };
    const ret = win.__onFspkPending();
    t("__onFspkPending 返回 Promise", !!ret && typeof ret.then === "function");
    if (ret && typeof ret.then === "function") await ret;
    eq("热启动 __onFspkPending 触发预览卡", shown, ["LazyPack", "LazyPack"]);
  }

  /* P8：PF-6 懒加载半途（fspk_entry 已加载但 fspk 组未就绪）click/change 委托让位给 lazy.js 桩，防止双触发与提前落入兜底 toast */
  {
    let ready = false;
    let resolveGroup;
    const groupPromise = new Promise(r => { resolveGroup = r; });
    const shown = [];
    const toasts = [];
    let parseCount = 0;
    let inpClicks = 0;
    const docListeners = [];
    const fakeInp = { click() { inpClicks++; } };
    const fakeDoc = {
      __pf6FspkBound: true,
      addEventListener(type, fn, cap) { docListeners.push({ type, fn, cap }); },
      removeEventListener(type, fn, cap) {
        const idx = docListeners.findIndex(x => x.type === type && x.fn === fn && x.cap === cap);
        if (idx >= 0) docListeners.splice(idx, 1);
      },
      getElementById(id) { return id === "fspk_file" ? fakeInp : null; }
    };
    const dispatchDoc = (type, evt) => {
      docListeners.filter(x => x.type === type).forEach(x => x.fn(evt));
    };
    const win = {
      FSPK_MANIFEST: M,
      FSPK_IMPORT: {
        parsePack: async () => { parseCount++; return { manifest: { title: "MidLazyPack" } }; }
      },
      RP_LAZY: {
        groupReady: name => name === "fspk" && ready,
        ensureGroup: name => (name === "fspk" ? groupPromise : Promise.resolve())
      },
      toast: msg => { toasts.push(msg); }
    };
    /* 模拟 lazy.js 在启动时先挂上的 click/change 桩 */
    fakeDoc.addEventListener("click", e => {
      if (win.RP_LAZY.groupReady("fspk")) return;
      const el = e.target;
      if (!el || !el.getAttribute || el.getAttribute("data-fspk-import") !== "pick") return;
      win.RP_LAZY.ensureGroup("fspk").then(() => { if (el.click) el.click(); });
    }, true);
    fakeDoc.addEventListener("change", e => {
      if (win.RP_LAZY.groupReady("fspk")) return;
      const el = e.target;
      if (!el || el.id !== "fspk_file") return;
      const file = el.files && el.files[0];
      if (!file) return;
      win.RP_LAZY.ensureGroup("fspk").then(() => {
        if (win.FSPK_ENTRY && win.FSPK_ENTRY.importFile) return win.FSPK_ENTRY.importFile(file);
      });
    }, true);

    const sb = {
      window: win,
      document: fakeDoc,
      Uint8Array, ArrayBuffer, Buffer, Error, Promise, JSON, String, Number, Math, Array, Object, isFinite,
      console
    };
    vm.runInNewContext(read("www/js/fspk_entry.js"), sb);

    /* 1) 半途 click：lazy.js 拦截并排重放，entry 不应同时再触发一次 inp.click() */
    const pickBtn = {
      getAttribute: k => (k === "data-fspk-import" ? "pick" : null),
      parentNode: fakeDoc,
      click() { dispatchDoc("click", { target: pickBtn, preventDefault() {}, stopPropagation() {} }); }
    };
    dispatchDoc("click", { target: pickBtn, preventDefault() {}, stopPropagation() {} });
    eq("PF-6 组未就绪时 click 不抢先触发 inp.click", inpClicks, 0);

    /* 2) 半途 change：lazy.js 排队等待组就绪，entry 不应在 fspk_preview 未加载时提前导入 */
    const fakeFile = { name: "mid.zip", size: 4, arrayBuffer: () => Promise.resolve(new Uint8Array([1, 2, 3, 4]).buffer) };
    const fileInput = { id: "fspk_file", files: [fakeFile], value: "C:\\mid.zip" };
    dispatchDoc("change", { target: fileInput });
    await new Promise(r => setTimeout(r, 10));
    eq("PF-6 组未就绪时 change 不抢先解析", parseCount, 0);
    eq("PF-6 组未就绪时 change 不落入待接入兜底 toast", toasts.length, 0);

    /* 3) 组就绪后：lazy.js 重放 click 与执行导入，仅各自执行 1 次并正常渲染预览卡 */
    win.showFspkPreview = res => { shown.push(res.manifest.title); return res; };
    ready = true;
    resolveGroup();
    await new Promise(r => setTimeout(r, 20));
    eq("组就绪后重放 click 仅触发一次 inp.click", inpClicks, 1);
    eq("组就绪后导入仅解析一次（不双导入）", parseCount, 1);
    eq("组就绪后正常渲染预览卡", shown, ["MidLazyPack"]);
    eq("组就绪后未弹兜底 toast", toasts.length, 0);
  }

  /* ── 3. 书库入口条：data-* + 无 onclick ── */
  const bar = ENTRY.importBarHTML();
  t("入口条含按钮文案", bar.indexOf("导入剧本包") > 0);
  t("按钮只挂 data-fspk-import=pick", /data-fspk-import="pick"/.test(bar));
  t("隐藏 file input 限定后缀", /<input type="file" id="fspk_file" accept="\.fusheng,\.fusheng\.zip,\.zip"/.test(bar));
  t("入口条不拼 onclick", bar.indexOf("onclick") < 0);
  const entrySrc = read("www/js/fspk_entry.js");
  t("entry 模块无 onclick 属性拼接", entrySrc.indexOf("onclick=") < 0);
  t("file input 走委托（change 监听 id=fspk_file）",
    /addEventListener\("change"/.test(entrySrc) && /el\.id !== "fspk_file"/.test(entrySrc));

  /* ── 4. Android 静态断言（M5） ── */
  const manifest = read("android/AndroidManifest.xml");
  const java = read("android/src/com/ling/novelreader/MainActivity.java");
  const html = read("www/index.html");
  const shelf = read("www/js/app_shelf.js");

  t("Manifest: VIEW intent-filter", /android.intent.action.VIEW/.test(manifest));
  t("Manifest: SEND intent-filter", /android.intent.action.SEND/.test(manifest));
  t("Manifest: application/zip", /android:mimeType="application\/zip"/.test(manifest));
  t("Manifest: application/octet-stream", /android:mimeType="application\/octet-stream"/.test(manifest));
  t("Manifest: pathPattern .fush·eng（双反斜杠转义）", /android:pathPattern="\.\*\\\\\.fusheng\.\*"/.test(manifest));
  t("Manifest: content/file scheme", /android:scheme="content"/.test(manifest) && /android:scheme="file"/.test(manifest));
  t("Manifest: singleTop（复用实例走 onNewIntent）", /android:launchMode="singleTop"/.test(manifest));
  t("Manifest: 启动器 filter 保留", /android.intent.category.LAUNCHER/.test(manifest));

  t("Java: onNewIntent 处理热启动", /protected void onNewIntent\(Intent intent\)/.test(java));
  t("Java: 冷启动读取 getIntent()", /handleIncomingIntent\(getIntent\(\)\)/.test(java));
  t("Java: onPageFinished 通知 JS", /public void onPageFinished\(/.test(java) && /notifyFspkPending\(\)/.test(java));
  t("Java: VIEW 与 SEND 都取 data/EXTRA_STREAM", /Intent.ACTION_SEND.equals\(action\)/.test(java)
    && /getParcelableExtra\(Intent.EXTRA_STREAM\)/.test(java));
  t("Java: content:// 用 ContentResolver 读", /getContentResolver\(\)\.openInputStream\(uri\)/.test(java));
  t("Java: 导入上限 20MB", /FSPK_IMPORT_MAX = 20L \* 1024 \* 1024/.test(java));
  t("Java: 超限拒绝（too_large）", /fspkPendingError = "too_large"/.test(java));
  t("Java: 读文件失败/空包有错误码", /"read_failed"/.test(java) && /"empty"/.test(java));
  t("Java: 拉取式 info/chunk/clear", /public String fspkPendingInfo\(/.test(java)
    && /public String fspkPendingChunk\(/.test(java) && /public void fspkPendingClear\(/.test(java));
  t("Java: 显示名清洗（防路径字符）", /name\.replaceAll\("\[\^\\\\w\.\\\\-\]", "_"\)/.test(java));
  t("Java: 只收 content/file scheme", /"content"\.equals\(scheme\) \|\| "file"\.equals\(scheme\)/.test(java));

  /* PF-6：fspk 整组懒加载，组内序 import 先于 entry */
  const lazyE = fs.readFileSync(path.join(__dirname, "../www/rp/lazy.js"), "utf8");
  t("fspk 懒加载组内 fspk_import 在 fspk_entry 之前（index 不静态引入）",
    html.indexOf('src="js/fspk_import.js"') === -1
    && lazyE.indexOf('"js/fspk_import.js"') > 0
    && lazyE.indexOf('"js/fspk_import.js"') < lazyE.indexOf('"js/fspk_entry.js"'));
  t("app_shelf 拼接导入入口条", /fspkImportBarHTML/.test(shelf));
  t("app_shelf 未新增 onclick 拼接包字段", !/onclick=[^>]*fspkImportBarHTML/.test(shelf));

  console.log("\n" + pass + " passed, " + fail + " failed");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("UNCAUGHT", e && e.stack || e); process.exit(1); });
