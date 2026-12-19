/* fspk_share.js 打磨专项回归（边界、类型安全、异常不泄漏 token、异步桥、浏览器分支） */
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const M = require("../www/js/fspk_manifest.js");
const S = require("../www/js/fspk_share.js");

function loadBrowserShare(opts){
  opts = opts || {};
  const code = fs.readFileSync(path.join(__dirname, "../www/js/fspk_share.js"), "utf8");
  const defaultBtoa = function(str){
    for (let i = 0; i < str.length; i++) {
      if (str.charCodeAt(i) > 0xFF) {
        const e = new Error("The string to be encoded contains characters outside of the Latin1 range.");
        e.name = "InvalidCharacterError";
        throw e;
      }
    }
    return Buffer.from(str, "latin1").toString("base64");
  };
  const sandbox = {
    window: { FSPK_MANIFEST: M },
    btoa: opts.btoa || defaultBtoa,
    Uint8Array, Int8Array, Uint16Array, ArrayBuffer, DataView,
    Error, TypeError, Promise, Math, Object, String, RegExp, isFinite,
    Buffer: undefined
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(code, sandbox);
  return sandbox.window.FSPK_SHARE;
}

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const eq = (n, a, b) => t(n + " (got " + JSON.stringify(a) + ", want " + JSON.stringify(b) + ")",
  JSON.stringify(a) === JSON.stringify(b));

async function expectReject(name, fn, code){
  let err = null;
  try { await fn(); } catch (e) { err = e; }
  t(name + (err ? " (got code=" + err.code + ", msg=" + err.message + ")" : " (resolved instead of rejecting)"),
    !!err && (!code || err.code === code));
  return err;
}

function makeChunkBridge(){
  const calls = { begin: [], write: [], end: [], share: [], abort: [] };
  let buf = Buffer.alloc(0);
  const bridge = {
    fspkPackBegin(name, total){ calls.begin.push({ name, total }); return "tok-1"; },
    fspkPackWrite(tok, b64){
      const raw = Buffer.from(b64, "base64");
      calls.write.push({ tok, len: b64.length, size: raw.length });
      buf = Buffer.concat([buf, raw]);
      return true;
    },
    fspkPackEnd(tok){ calls.end.push(tok); return true; },
    fspkPackShare(name){ calls.share.push(name); },
    fspkPackAbort(tok){ calls.abort.push(tok); }
  };
  return { bridge, calls, assembled: () => buf };
}

(async () => {
  const small = new Uint8Array([1, 2, 3, 4]);

  /* ── P1: deliver() 中 opts.fileName 必须走 sanitizeFileName ── */
  {
    const fb = makeChunkBridge();
    await expectReject("P1: opts.fileName 含 ../ 被拒",
      () => S.deliver(fb.bridge, "safe.fusheng.zip", small, { fileName: "../../evil.fusheng.zip" }),
      "E_BAD_FILENAME");
    eq("P1: opts.fileName 含 ../ 不调 begin", fb.calls.begin.length, 0);

    await expectReject("P1: opts.fileName 含 / 被拒",
      () => S.deliver(fb.bridge, "safe.fusheng.zip", small, { fileName: "sub/evil.fusheng.zip" }),
      "E_BAD_FILENAME");

    await expectReject("P1: opts.fileName 超长被拒",
      () => S.deliver(fb.bridge, "safe.fusheng.zip", small, { fileName: "a".repeat(130) + ".fusheng.zip" }),
      "E_BAD_FILENAME");

    await expectReject("P1: opts.fileName 非字符串被拒",
      () => S.deliver(fb.bridge, "safe.fusheng.zip", small, { fileName: 12345 }),
      "E_BAD_FILENAME");

    const r = await S.deliver(fb.bridge, "safe.fusheng.zip", small, { fileName: "中文名" });
    eq("P1: opts.fileName 中文名被清洗并补后缀", r.fileName, "___.fusheng.zip");
    eq("P1: 传给 begin 的是清洗后的文件名", fb.calls.begin[0].name, "___.fusheng.zip");

    const r2 = await S.deliver(fb.bridge, "fallback.fusheng.zip", small, { fileName: "" });
    eq("P1: opts.fileName 为空串时回退 fileName", r2.fileName, "fallback.fusheng.zip");
  }

  /* ── P2: sanitizeFileName 与 packFileNameFor 边界漏洞 ── */
  {
    eq("P2: 尾随点号 foo. 不会拼出含 .. 的非法名", S.sanitizeFileName("foo."), null);
    eq("P2: 尾随点号 foo.fusheng. 不会拼出含 .. 的非法名", S.sanitizeFileName("foo.fusheng."), null);
    eq("P2: 裸后缀 .zip 拒（不得生成隐藏空基名 .fusheng.zip）", S.sanitizeFileName(".zip"), null);
    eq("P2: 裸后缀 .fusheng 拒", S.sanitizeFileName(".fusheng"), null);
    eq("P2: 裸后缀 .fusheng.zip 拒", S.sanitizeFileName(".fusheng.zip"), null);
    eq("P2: 裸后缀 .FUSHENG.ZIP 拒", S.sanitizeFileName(".FUSHENG.ZIP"), null);
    eq("P2: 裸组合 .zip.fusheng 拒", S.sanitizeFileName(".zip.fusheng"), null);

    eq("P2: packFileNameFor(null) 拒", S.packFileNameFor(null), null);
    eq("P2: packFileNameFor(undefined) 拒", S.packFileNameFor(undefined), null);
    eq("P2: packFileNameFor('') 拒", S.packFileNameFor(""), null);
    eq("P2: packFileNameFor(123) 拒", S.packFileNameFor(123), null);
    eq("P2: packFileNameFor({}) 拒", S.packFileNameFor({}), null);
    let noProtoRes = "THREW";
    try { noProtoRes = S.packFileNameFor(Object.create(null)); } catch (e) { noProtoRes = "THREW:" + e.name; }
    eq("P2: packFileNameFor(Object.create(null)) 不崩且返回 null", noProtoRes, null);

    for (const sample of ["ava.qinganlu", "清安录", "ava.zip", "ava.fusheng", "a-b_1.2"]) {
      const out = S.sanitizeFileName(sample);
      t("P2: 幂等与无 .. 不变量 (" + sample + " -> " + out + ")",
        typeof out === "string" && out.indexOf("..") < 0 && S.sanitizeFileName(out) === out);
    }
  }

  /* ── P3: chunkPlan 与 opts.chunkSize 边界（防死循环/小数错位/空计划调 begin） ── */
  {
    eq("P3: chunkPlan 非整数 len=3.5 返回 []", S.chunkPlan(3.5, 2), []);
    eq("P3: chunkPlan 字符串 len='10' 返回 []", S.chunkPlan("10", 2), []);
    eq("P3: chunkPlan 小数 chunkSize=0.5 返回 []", S.chunkPlan(10, 0.5), []);
    eq("P3: chunkPlan 小数 chunkSize=2.5 返回 []", S.chunkPlan(10, 2.5), []);
    eq("P3: chunkPlan chunkSize=Infinity 返回 []", S.chunkPlan(100, Infinity), []);
    eq("P3: chunkPlan chunkSize=NaN 返回 []", S.chunkPlan(100, NaN), []);
    eq("P3: chunkPlan chunkSize=0 返回 []", S.chunkPlan(100, 0), []);
    eq("P3: chunkPlan chunkSize='bad' 返回 []", S.chunkPlan(100, "bad"), []);
    eq("P3: chunkPlan 默认 chunkSize 正常", S.chunkPlan(100), [{ offset: 0, size: 100 }]);

    for (const badCs of [-1, 0, 0.5, NaN, Infinity, "bad", S.ND_SINGLE_OP_MAX + 1]) {
      const fb = makeChunkBridge();
      await expectReject("P3: deliver 非法 chunkSize=" + String(badCs) + " 报错",
        () => S.deliver(fb.bridge, "a.fusheng.zip", small, { chunkSize: badCs }),
        "E_BAD_CHUNK_SIZE");
      eq("P3: 非法 chunkSize=" + String(badCs) + " 不得先调 fspkPackBegin", fb.calls.begin.length, 0);
    }

    /* 放在最后验证 Infinity 不死循环（旧代码此处会 OOM/超时） */
    eq("P3: chunkPlan(Infinity, 1024) 不死循环返回 []", S.chunkPlan(Infinity, 1024), []);
  }

  /* ── P4: bytesToBase64 浏览器分支 & deliver/chunkedDeliver 字节类型与入口校验 ── */
  {
    const BS = loadBrowserShare();
    const raw = new Uint8Array([72, 105, 33, 0, 255]);
    eq("P4: 浏览器 bytesToBase64(Uint8Array) 与 Node 一致", BS.bytesToBase64(raw), S.bytesToBase64(raw));

    const ab = new Uint8Array([72, 105, 33]).buffer;
    eq("P4: 浏览器 bytesToBase64(ArrayBuffer) 不静默丢数据", BS.bytesToBase64(ab), "SGkh");
    eq("P4: Node bytesToBase64(ArrayBuffer) 一致", S.bytesToBase64(ab), "SGkh");

    const dv = new DataView(ab, 1, 2);
    eq("P4: 浏览器 bytesToBase64(DataView 子切片) 不静默丢数据", BS.bytesToBase64(dv), "aSE=");
    eq("P4: Node bytesToBase64(DataView 子切片) 一致", S.bytesToBase64(dv), "aSE=");

    const i8 = new Int8Array([-1, 0, 1]);
    let bI8 = "THREW";
    try { bI8 = BS.bytesToBase64(i8); } catch (e) { bI8 = "THREW:" + e.name; }
    eq("P4: 浏览器 bytesToBase64(Int8Array 负值) 不崩且结果正确", bI8, "/wAB");
    eq("P4: Node bytesToBase64(Int8Array) 与浏览器一致", S.bytesToBase64(i8), "/wAB");

    const u16 = new Uint16Array([0x0102]);
    const expectedU16 = Buffer.from(u16.buffer, u16.byteOffset, u16.byteLength).toString("base64");
    eq("P4: Node bytesToBase64(Uint16Array) 不截断高字节", S.bytesToBase64(u16), expectedU16);
    eq("P4: 浏览器 bytesToBase64(Uint16Array) 与 Node 一致", BS.bytesToBase64(u16), expectedU16);

    let badB64Err = null;
    try { BS.bytesToBase64("not-bytes"); } catch (e) { badB64Err = e; }
    t("P4: bytesToBase64 拒绝非字节输入（抛 TypeError）", badB64Err instanceof TypeError);

    for (const badBytes of ["hello", { length: 10 }, [1, 2, 3]]) {
      const fb = makeChunkBridge();
      let syncThrew = false;
      let rej = null;
      try {
        await S.deliver(fb.bridge, "a.fusheng.zip", badBytes);
      } catch (e) {
        rej = e;
      }
      try {
        const p = S.deliver(fb.bridge, "a.fusheng.zip", badBytes);
        if (!p || typeof p.then !== "function") syncThrew = true;
        else await p.catch(() => {});
      } catch (e) {
        syncThrew = true;
      }
      t("P4: deliver 非法字节 " + JSON.stringify(badBytes) + " 返回 rejected Promise 且不触发同步异常",
        !syncThrew && !!rej && rej.code === "E_BAD_BYTES");
      eq("P4: deliver 非法字节 " + JSON.stringify(badBytes) + " 不得调 begin 泄漏 token",
        fb.calls.begin.length, 0);
    }

    const fbAb = makeChunkBridge();
    const rAb = await S.deliver(fbAb.bridge, "ab.fusheng.zip", ab, { chunkSize: 2 });
    eq("P4: deliver 接受 ArrayBuffer 并正确分块送达", rAb.bytes, 3);
    t("P4: ArrayBuffer 拼回字节完整", Buffer.compare(fbAb.assembled(), Buffer.from([72, 105, 33])) === 0);

    const fbNull = makeChunkBridge();
    let nullSyncThrew = false;
    let nullErr = null;
    try {
      const p = S.chunkedDeliver(fbNull.bridge, "a.fusheng.zip", null);
      await p.catch(e => { nullErr = e; });
    } catch (e) {
      nullSyncThrew = true;
    }
    t("P4: 直接调 chunkedDeliver(null bytes) 不得同步抛错且返回 E_EMPTY_PACK",
      !nullSyncThrew && !!nullErr && nullErr.code === "E_EMPTY_PACK");

    const fbPath = makeChunkBridge();
    await expectReject("P4: 直接调 chunkedDeliver 拒绝非法文件名",
      () => S.chunkedDeliver(fbPath.bridge, "../evil.fusheng.zip", small),
      "E_BAD_FILENAME");
    eq("P4: chunkedDeliver 非法文件名不调 begin", fbPath.calls.begin.length, 0);

    const fbHuge = makeChunkBridge();
    await expectReject("P4: 直接调 chunkedDeliver 拒绝超 20MB 包",
      () => S.chunkedDeliver(fbHuge.bridge, "huge.fusheng.zip", new Uint8Array(20 * 1024 * 1024 + 1)),
      "E_PACK_TOO_LARGE");
    eq("P4: chunkedDeliver 超限包不调 begin", fbHuge.calls.begin.length, 0);

    const partialCalls = { begin: 0, write: 0, end: 0 };
    const partialBridge = {
      fspkPackBegin(){ partialCalls.begin++; return "tok"; },
      fspkPackWrite(){ partialCalls.write++; return true; },
      fspkPackEnd(){ partialCalls.end++; return true; }
      /* 故意缺 fspkPackShare */
    };
    await expectReject("P4: 直接调 chunkedDeliver 遇到残缺桥直接拒",
      () => S.chunkedDeliver(partialBridge, "a.fusheng.zip", small),
      "E_NO_BRIDGE");
    eq("P4: 残缺桥不得白调 begin/write/end 落盘", partialCalls, { begin: 0, write: 0, end: 0 });
  }

  /* ── P5: 分块不栈溢出、编码异常 abort 不漏 token、异步桥不吞失败、无未捕获拒绝 ── */
  {
    const unhandled = [];
    const onUnhandled = (reason) => { unhandled.push(reason); };
    process.on("unhandledRejection", onUnhandled);

    /* (a) 20000 块同步写入不得 RangeError 栈溢出 */
    const many = new Uint8Array(20000);
    for (let i = 0; i < many.length; i++) many[i] = i & 0xFF;
    let manyWriteCount = 0;
    let manyBytes = 0;
    const manyCalls = { begin: 0, end: 0, share: 0, abort: 0 };
    const manyBridge = {
      fspkPackBegin(){ manyCalls.begin++; return "tok-many"; },
      fspkPackWrite(tok, b64){ manyWriteCount++; manyBytes += Buffer.from(b64, "base64").length; return true; },
      fspkPackEnd(){ manyCalls.end++; return true; },
      fspkPackShare(){ manyCalls.share++; },
      fspkPackAbort(){ manyCalls.abort++; }
    };
    let manyErr = null, manyRes = null;
    try {
      manyRes = await S.deliver(manyBridge, "many.fusheng.zip", many, { chunkSize: 1 });
    } catch (e) { manyErr = e; }
    t("P5: 20000 块不触发栈溢出" + (manyErr ? " (err=" + manyErr.name + ":" + manyErr.message + ")" : ""),
      !manyErr && !!manyRes && manyRes.chunks === 20000 && manyWriteCount === 20000 && manyBytes === 20000);
    eq("P5: 20000 块正常完成 begin/end/share 且不 abort", manyCalls, { begin: 1, end: 1, share: 1, abort: 0 });

    /* (b) 分块编码（btoa）中途抛错：须异步 reject E_BRIDGE_WRITE 并 abort 释放 token */
    let btoaCalls = 0;
    const BSThrow = loadBrowserShare({
      btoa(str){
        if (++btoaCalls >= 2) throw new Error("btoa boom");
        return Buffer.from(str, "latin1").toString("base64");
      }
    });
    const fbEnc = makeChunkBridge();
    let encSyncThrew = false;
    let encErr = null;
    try {
      const p = BSThrow.deliver(fbEnc.bridge, "enc.fusheng.zip", small, { chunkSize: 2 });
      await p.catch(e => { encErr = e; });
    } catch (e) {
      encSyncThrew = true;
      encErr = e;
    }
    t("P5: 块编码抛错不得同步炸出且 reject 为 E_BRIDGE_WRITE",
      !encSyncThrew && !!encErr && encErr.code === "E_BRIDGE_WRITE");
    eq("P5: 块编码抛错后必须 abort 释放 token", fbEnc.calls.abort, ["tok-1"]);
    eq("P5: 块编码抛错后不调 end/share", { end: fbEnc.calls.end.length, share: fbEnc.calls.share.length }, { end: 0, share: 0 });

    /* (c) 异步桥正常路径 */
    function makeAsyncBridge(overrides){
      const calls = { begin: [], write: [], end: [], share: [], abort: [] };
      let buf = Buffer.alloc(0);
      const bridge = Object.assign({
        fspkPackBegin(name, total){ calls.begin.push({ name, total }); return Promise.resolve("async-tok"); },
        fspkPackWrite(tok, b64){
          const raw = Buffer.from(b64, "base64");
          calls.write.push({ tok, size: raw.length });
          buf = Buffer.concat([buf, raw]);
          return Promise.resolve(true);
        },
        fspkPackEnd(tok){ calls.end.push(tok); return Promise.resolve(true); },
        fspkPackShare(name){ calls.share.push(name); return Promise.resolve(); },
        fspkPackAbort(tok){ calls.abort.push(tok); return Promise.resolve(); }
      }, overrides || {});
      return { bridge, calls, assembled: () => buf };
    }

    const abOk = makeAsyncBridge();
    const rAsync = await S.deliver(abOk.bridge, "async.fusheng.zip", small, { chunkSize: 2 });
    eq("P5: 异步桥正常路径完成", rAsync, { via: "bridge", chunks: 2, fileName: "async.fusheng.zip", bytes: 4 });
    eq("P5: 异步桥 write 收到解包后的真实 token 字符串", abOk.calls.write.map(w => w.tok), ["async-tok", "async-tok"]);
    eq("P5: 异步桥 end 收到真实 token", abOk.calls.end, ["async-tok"]);
    t("P5: 异步桥拼回字节一致", Buffer.compare(abOk.assembled(), Buffer.from(small)) === 0);

    /* 异步 begin 返回 Promise.resolve(null) */
    const abBeginNull = makeAsyncBridge({ fspkPackBegin(){ return Promise.resolve(null); } });
    await expectReject("P5: 异步 begin 返回 Promise.resolve(null) 被拒 E_BRIDGE_BEGIN",
      () => S.deliver(abBeginNull.bridge, "a.fusheng.zip", small, { chunkSize: 2 }),
      "E_BRIDGE_BEGIN");
    eq("P5: 异步 begin null 不调 write/end/share/abort",
      { w: abBeginNull.calls.write.length, e: abBeginNull.calls.end.length, s: abBeginNull.calls.share.length, a: abBeginNull.calls.abort.length },
      { w: 0, e: 0, s: 0, a: 0 });

    /* 异步 begin 返回 Promise.reject */
    const abBeginRej = makeAsyncBridge({ fspkPackBegin(){ return Promise.reject(new Error("begin async fail")); } });
    await expectReject("P5: 异步 begin reject 包装为 E_BRIDGE_BEGIN",
      () => S.deliver(abBeginRej.bridge, "a.fusheng.zip", small, { chunkSize: 2 }),
      "E_BRIDGE_BEGIN");
    eq("P5: 异步 begin reject 不调 write/abort", { w: abBeginRej.calls.write.length, a: abBeginRej.calls.abort.length }, { w: 0, a: 0 });

    /* 异步 write 返回 Promise.resolve(false) — 不得吞掉失败 */
    let wn1 = 0;
    const abWriteFalse = makeAsyncBridge({
      fspkPackWrite(tok){ return Promise.resolve(++wn1 < 2); }
    });
    await expectReject("P5: 异步 write 返回 Promise.resolve(false) 不吞失败且拒 E_BRIDGE_WRITE",
      () => S.deliver(abWriteFalse.bridge, "a.fusheng.zip", small, { chunkSize: 2 }),
      "E_BRIDGE_WRITE");
    eq("P5: 异步 write false 触发 abort 一次且不调 end/share",
      { a: abWriteFalse.calls.abort, e: abWriteFalse.calls.end.length, s: abWriteFalse.calls.share.length },
      { a: ["async-tok"], e: 0, s: 0 });

    /* 异步 write 返回 Promise.reject + abort 自身返回 rejected Promise */
    const abWriteRej = makeAsyncBridge({
      fspkPackWrite(){ return Promise.reject(new Error("disk full")); },
      fspkPackAbort(tok){ abWriteRej.calls.abort.push(tok); return Promise.reject(new Error("abort cleanup fail")); }
    });
    await expectReject("P5: 异步 write reject 包装为 E_BRIDGE_WRITE",
      () => S.deliver(abWriteRej.bridge, "a.fusheng.zip", small, { chunkSize: 2 }),
      "E_BRIDGE_WRITE");
    eq("P5: 异步 write reject 触发 abort 一次且不调 share",
      { a: abWriteRej.calls.abort, s: abWriteRej.calls.share.length },
      { a: ["async-tok"], s: 0 });

    /* 异步 end 返回 Promise.resolve(false) — 不得吞掉失败并分享坏包 */
    const abEndFalse = makeAsyncBridge({ fspkPackEnd(){ return Promise.resolve(false); } });
    await expectReject("P5: 异步 end 返回 Promise.resolve(false) 不吞失败且拒 E_BRIDGE_WRITE",
      () => S.deliver(abEndFalse.bridge, "a.fusheng.zip", small, { chunkSize: 2 }),
      "E_BRIDGE_WRITE");
    eq("P5: 异步 end false 触发 abort 且不调 share",
      { a: abEndFalse.calls.abort, s: abEndFalse.calls.share.length },
      { a: ["async-tok"], s: 0 });

    /* 异步 end 返回 Promise.reject */
    const abEndRej = makeAsyncBridge({ fspkPackEnd(){ return Promise.reject(new Error("fsync err")); } });
    await expectReject("P5: 异步 end reject 包装为 E_BRIDGE_WRITE",
      () => S.deliver(abEndRej.bridge, "a.fusheng.zip", small, { chunkSize: 2 }),
      "E_BRIDGE_WRITE");
    eq("P5: 异步 end reject 触发 abort 且不调 share",
      { a: abEndRej.calls.abort, s: abEndRej.calls.share.length },
      { a: ["async-tok"], s: 0 });

    /* 异步 share 返回 Promise.reject — 不得谎报成功或漏 UnhandledRejection */
    const abShareRej = makeAsyncBridge({ fspkPackShare(){ return Promise.reject(new Error("no chooser")); } });
    await expectReject("P5: 异步 share reject 包装为 E_BRIDGE_SHARE",
      () => S.deliver(abShareRej.bridge, "a.fusheng.zip", small, { chunkSize: 2 }),
      "E_BRIDGE_SHARE");
    eq("P5: 异步 share reject 不误调 abort（end 已提交）", abShareRej.calls.abort.length, 0);

    await new Promise(r => setImmediate(r));
    process.removeListener("unhandledRejection", onUnhandled);
    eq("P5: 全程零 UnhandledRejection", unhandled.length, 0);
  }

  /* ── P6: 旧桥单次路径 sharePackFile 返回 rejected Promise 时错误码一致包装为 E_BRIDGE_SHARE ── */
  {
    const legacySyncThrow = {
      sharePackFile(){ throw new Error("sync share err"); }
    };
    const eSync = await expectReject("P6: 旧桥 sharePackFile 同步抛错包装为 E_BRIDGE_SHARE",
      () => S.deliver(legacySyncThrow, "old.fusheng.zip", small),
      "E_BRIDGE_SHARE");
    t("P6: 旧桥同步抛错消息带统一前缀", !!eSync && /调起系统分享失败：sync share err/.test(eSync.message));

    const legacyAsyncReject = {
      sharePackFile(){ return Promise.reject(new Error("async share err")); }
    };
    const eAsync = await expectReject("P6: 旧桥 sharePackFile 异步 reject 包装为 E_BRIDGE_SHARE",
      () => S.deliver(legacyAsyncReject, "old.fusheng.zip", small),
      "E_BRIDGE_SHARE");
    t("P6: 旧桥异步 reject 消息带统一前缀", !!eAsync && /调起系统分享失败：async share err/.test(eAsync.message));

    const legacyAsyncRejectStr = {
      sharePackFile(){ return Promise.reject("denied"); }
    };
    const eStr = await expectReject("P6: 旧桥 sharePackFile 异步 reject 字符串仍包装为 E_BRIDGE_SHARE",
      () => S.deliver(legacyAsyncRejectStr, "old.fusheng.zip", small),
      "E_BRIDGE_SHARE");
    t("P6: 旧桥异步 reject 字符串消息保留原因", !!eStr && /调起系统分享失败：denied/.test(eStr.message));
  }

  console.log("\n" + pass + " passed, " + fail + " failed");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("UNCAUGHT", e); process.exit(1); });
